import asyncio
import email
import imaplib
import io
import os
import re
import unicodedata
from datetime import UTC, datetime, timedelta
from email.message import Message
from email.utils import parseaddr, parsedate_to_datetime
from typing import Any

from openpyxl import load_workbook

try:
    from core.base_scraper import BaseScraper
except (ImportError, ValueError):
    from etl.core.base_scraper import BaseScraper

ASUNTO = "LISTA DE PRECIOS"
DIAS_A_REVISAR = 4
MAX_ADJUNTO_BYTES = 25 * 1024 * 1024
MIN_PRODUCTOS = 1000
COLUMNAS = {
    "ean": "cbarra",
    "producto": "producto",
    "stock": "stock",
    "precio": "precio final por b2b",
    "normal": "precio normal",
}


def _normalizar(texto: Any) -> str:
    base = (
        unicodedata.normalize("NFKD", str(texto or ""))
        .encode("ascii", "ignore")
        .decode()
    )
    return re.sub(r"\s+", " ", base).strip().lower()


def _numero(valor: Any) -> float | None:
    if valor is None or valor == "":
        return None
    if isinstance(valor, int | float):
        return float(valor)
    limpio = re.sub(r"[^\d,.-]", "", str(valor)).replace(".", "").replace(",", ".")
    try:
        return float(limpio)
    except ValueError:
        return None


def _ean(valor: Any) -> str | None:
    if valor is None:
        return None
    texto = (
        str(int(valor))
        if isinstance(valor, float) and valor.is_integer()
        else str(valor).strip()
    )
    texto = texto.split()[0] if texto else ""
    return texto if re.fullmatch(r"\d{8,14}", texto) else None


def leer_excel_stock(contenido: bytes) -> list[dict[str, Any]]:
    libro = load_workbook(io.BytesIO(contenido), read_only=True, data_only=True)
    try:
        hoja = libro.worksheets[0]
        filas = hoja.iter_rows(values_only=True)
        indices: dict[str, int] | None = None
        for _, fila in zip(range(15), filas, strict=False):
            nombres = [_normalizar(c) for c in fila]
            if COLUMNAS["ean"] in nombres and COLUMNAS["precio"] in nombres:
                indices = {
                    clave: nombres.index(col)
                    for clave, col in COLUMNAS.items()
                    if col in nombres
                }
                break
        if indices is None or not {"ean", "producto", "stock", "precio"} <= set(
            indices
        ):
            raise ValueError(
                "El Excel no tiene las columnas esperadas (Cbarra, Producto, Stock, PRECIO FINAL POR B2B)."
            )

        por_ean: dict[str, dict[str, Any]] = {}
        for fila in filas:

            def celda(clave: str, fila=fila) -> Any:
                i = indices.get(clave)
                return fila[i] if i is not None and i < len(fila) else None

            ean = _ean(celda("ean"))
            nombre = str(celda("producto") or "").strip()
            precio = _numero(celda("precio"))
            if precio is None or precio <= 0:
                precio = _numero(celda("normal"))
            stock = _numero(celda("stock")) or 0
            if not ean or not nombre or precio is None or precio <= 0:
                continue
            registro = por_ean.get(ean)
            if registro is None:
                por_ean[ean] = {
                    "codigo": ean,
                    "nombre_producto": nombre,
                    "precio": precio,
                    "stock": max(int(stock), 0),
                }
            else:
                registro["stock"] += max(int(stock), 0)
                registro["precio"] = min(registro["precio"], precio)
        return list(por_ean.values())
    finally:
        libro.close()


def adjunto_stock(mensaje: Message) -> tuple[str, bytes] | None:
    candidatos: list[tuple[str, bytes]] = []
    for parte in mensaje.walk():
        nombre = parte.get_filename() or ""
        if not nombre.lower().endswith(".xlsx"):
            continue
        contenido = parte.get_payload(decode=True) or b""
        if 0 < len(contenido) <= MAX_ADJUNTO_BYTES:
            candidatos.append((nombre, contenido))
    candidatos.sort(key=lambda c: ("stock" not in c[0].lower(), c[0]))
    return candidatos[0] if candidatos else None


def remitente_valido(
    mensaje: Message, dominio: str, reenviadores: frozenset[str] = frozenset()
) -> bool:
    _, direccion = parseaddr(mensaje.get("From", ""))
    direccion = direccion.lower()
    return (
        direccion.endswith("@" + dominio.lower().lstrip("@"))
        or direccion in reenviadores
    )


def fecha_mensaje(mensaje: Message) -> datetime | None:
    try:
        fecha = parsedate_to_datetime(mensaje.get("Date", ""))
    except (TypeError, ValueError):
        return None
    return fecha.astimezone(UTC) if fecha.tzinfo else fecha.replace(tzinfo=UTC)


class GlobalPharmaCorreoScraper(BaseScraper):
    def __init__(self):
        super().__init__(
            provider_id=int(os.getenv("GLOBAL_PHARMA_PROVEEDOR_ID", "2")),
            provider_name="Global Pharma",
            portal_url="https://b2b.global-pharma.cl",
            barcode_prefix="",
        )
        self.user = os.getenv("GP_CORREO_USER", "").strip()
        self.password = os.getenv("GP_CORREO_APP_PASSWORD", "").replace(" ", "").strip()
        self.servidor = os.getenv("GP_CORREO_IMAP", "imap.gmail.com").strip()
        self.dominio = os.getenv("GP_CORREO_REMITENTE", "global-pharma.cl").strip()
        self.reenviadores = frozenset(
            d.strip().lower()
            for d in os.getenv("GP_CORREO_REENVIADORES", "").split(",")
            if d.strip()
        )
        self.sin_novedades = False

    def _ultima_carga(self) -> datetime | None:
        if self.supabase is None:
            return None
        respuesta = (
            self.supabase.table("producto_proveedor")
            .select("fecha_actualizacion")
            .eq("id_proveedor", self.provider_id)
            .order("fecha_actualizacion", desc=True)
            .limit(1)
            .execute()
        )
        if not respuesta.data:
            return None
        fecha = datetime.fromisoformat(str(respuesta.data[0]["fecha_actualizacion"]))
        return fecha if fecha.tzinfo else fecha.replace(tzinfo=UTC)

    def _correos_recientes(self) -> list[Message]:
        desde = (datetime.now(UTC) - timedelta(days=DIAS_A_REVISAR)).strftime(
            "%d-%b-%Y"
        )
        with imaplib.IMAP4_SSL(self.servidor, timeout=60) as imap:
            imap.login(self.user, self.password)
            imap.select("INBOX", readonly=True)
            estado, datos = imap.search(None, "SINCE", desde, "SUBJECT", f'"{ASUNTO}"')
            if estado != "OK":
                raise RuntimeError(f"Búsqueda IMAP fallida: {estado}")
            mensajes = []
            for numero in (datos[0] or b"").split():
                estado, partes = imap.fetch(numero, "(BODY.PEEK[])")
                if estado == "OK" and partes and isinstance(partes[0], tuple):
                    mensajes.append(email.message_from_bytes(partes[0][1]))
            return mensajes

    def _extraer(self) -> list[dict[str, Any]]:
        candidatos = []
        for mensaje in self._correos_recientes():
            asunto = _normalizar(mensaje.get("Subject", ""))
            fecha = fecha_mensaje(mensaje)
            if (
                "global pharma" in asunto
                and fecha
                and remitente_valido(mensaje, self.dominio, self.reenviadores)
            ):
                candidatos.append((fecha, mensaje))
        if not candidatos:
            print(
                f"[{self.provider_name}] ℹ️ Sin correos de lista de precios en los últimos {DIAS_A_REVISAR} días."
            )
            self.sin_novedades = True
            return []

        fecha, mensaje = max(candidatos, key=lambda c: c[0])
        ultima = self._ultima_carga()
        if ultima and fecha <= ultima:
            print(
                f"[{self.provider_name}] ℹ️ Sin correo nuevo: el último ({fecha:%Y-%m-%d %H:%M} UTC) "
                f"ya se cargó ({ultima:%Y-%m-%d %H:%M} UTC)."
            )
            self.sin_novedades = True
            return []

        adjunto = adjunto_stock(mensaje)
        if adjunto is None:
            raise RuntimeError(
                "El correo más reciente no trae un Excel de stock adjunto."
            )
        nombre, contenido = adjunto
        registros = leer_excel_stock(contenido)
        print(
            f"[{self.provider_name}] 📧 Correo del {fecha:%Y-%m-%d %H:%M} UTC, adjunto '{nombre}': "
            f"{len(registros)} productos con EAN."
        )
        if len(registros) < MIN_PRODUCTOS:
            raise RuntimeError(
                f"El Excel trae solo {len(registros)} productos (mínimo esperado {MIN_PRODUCTOS}); no se carga."
            )
        return registros

    async def extract(self) -> list[dict[str, Any]]:
        if not self.user or not self.password:
            print(
                f"[{self.provider_name}] ℹ️ Credenciales (GP_CORREO_USER / GP_CORREO_APP_PASSWORD) no configuradas. Omitiendo."
            )
            return []
        return await asyncio.to_thread(self._extraer)
