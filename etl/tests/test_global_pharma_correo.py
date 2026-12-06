import io
from datetime import UTC, datetime
from email.message import EmailMessage

import pytest
from openpyxl import Workbook
from providers.global_pharma_correo import (
    GlobalPharmaCorreoScraper,
    adjunto_stock,
    leer_excel_stock,
    remitente_valido,
)

ENCABEZADO = [
    "Código",
    "Producto",
    "Laboratorio",
    "Stock",
    "Precio NORMAL",
    "Bonificacion B2B",
    "PRECIO FINAL POR B2B",
    "Pedido",
    "TOTAL",
    "CLINICOS E INYECTABLES",
    "EMPAQUE",
    "Vencimiento",
    "Cbarra",
]


def excel(filas, encabezado=ENCABEZADO) -> bytes:
    libro = Workbook()
    hoja = libro.active
    hoja.append([None, "STOCK 03 DE DICIEMBRE 2026"])
    hoja.append(encabezado)
    for fila in filas:
        hoja.append(fila)
    salida = io.BytesIO()
    libro.save(salida)
    return salida.getvalue()


def fila(ean, nombre="PRODUCTO", stock=10, normal=1000, final=900):
    bonificacion = normal - final if final is not None else 0
    return [
        1,
        nombre,
        "LAB",
        stock,
        normal,
        bonificacion,
        final,
        None,
        0,
        None,
        1,
        46662,
        ean,
    ]


def test_lee_ean_stock_y_precio_final():
    registros = leer_excel_stock(
        excel([fila(7800060005754, "AB ANTITUSIVO", 605, 3190, 2825)])
    )
    assert registros == [
        {
            "codigo": "7800060005754",
            "nombre_producto": "AB ANTITUSIVO",
            "precio": 2825.0,
            "stock": 605,
        }
    ]


def test_suma_stock_de_lotes_y_usa_el_menor_precio():
    registros = leer_excel_stock(
        excel(
            [
                fila("7804945004139", stock=68, final=3415),
                fila("7804945004139", stock=12, final=3400),
            ]
        )
    )
    assert len(registros) == 1
    assert registros[0]["stock"] == 80
    assert registros[0]["precio"] == 3400


def test_usa_precio_normal_si_falta_el_final():
    registros = leer_excel_stock(
        excel([fila("7800068010019", normal=4120, final=None)])
    )
    assert registros[0]["precio"] == 4120


def test_descarta_filas_sin_ean_valido_o_sin_precio():
    registros = leer_excel_stock(
        excel(
            [
                fila("ABC"),
                fila(None),
                fila("7800068010019", normal=0, final=0),
                fila("7800068010781"),
            ]
        )
    )
    assert [r["codigo"] for r in registros] == ["7800068010781"]


def test_error_si_cambia_el_formato():
    with pytest.raises(ValueError):
        leer_excel_stock(
            excel([fila("7800068010781")], encabezado=["Código", "Producto", "Stock"])
        )


def correo(
    remitente="Marlene <telemarketing5@global-pharma.cl>",
    adjuntos=(),
    fecha="Thu, 03 Dec 2026 10:48:00 -0300",
):
    mensaje = EmailMessage()
    mensaje["From"] = remitente
    mensaje["Subject"] = "LISTA DE PRECIOS ACTUALIZADA GLOBAL PHARMA 03-12-2026"
    mensaje["Date"] = fecha
    mensaje.set_content("Adjunto stock")
    for nombre, contenido in adjuntos:
        mensaje.add_attachment(
            contenido,
            maintype="application",
            subtype="vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            filename=nombre,
        )
    return mensaje


def test_elige_el_excel_de_stock_entre_varios_adjuntos():
    mensaje = correo(
        adjuntos=[
            ("OFERTA DENTAID.xlsx", b"x"),
            ("STOCK DICIEMBRE 03  2026.xlsx", b"y"),
        ]
    )
    assert adjunto_stock(mensaje) == ("STOCK DICIEMBRE 03  2026.xlsx", b"y")


def test_sin_excel_adjunto():
    assert adjunto_stock(correo()) is None


def test_solo_acepta_el_dominio_de_global_pharma():
    assert remitente_valido(correo(), "global-pharma.cl")
    assert not remitente_valido(
        correo(remitente="x@global-pharma.cl.otro.com"), "global-pharma.cl"
    )
    assert not remitente_valido(correo(remitente="falso@gmail.com"), "global-pharma.cl")


def test_acepta_reenvios_manuales_solo_de_direcciones_autorizadas():
    reenvio = correo(remitente="Farmacia <farmaciasahorrabien@gmail.com>")
    autorizados = frozenset({"farmaciasahorrabien@gmail.com"})
    assert remitente_valido(reenvio, "global-pharma.cl", autorizados)
    assert not remitente_valido(reenvio, "global-pharma.cl")
    assert not remitente_valido(
        correo(remitente="otra@gmail.com"), "global-pharma.cl", autorizados
    )


def test_carga_un_reenvio_manual_con_asunto_fwd(monkeypatch):
    monkeypatch.setenv("GP_CORREO_REENVIADORES", "FarmaciasAhorrabien@gmail.com")
    reenvio = correo(
        remitente="farmaciasahorrabien@gmail.com",
        adjuntos=[
            (
                "STOCK 04.xlsx",
                excel([fila(str(7800000000000 + i)) for i in range(1100)]),
            )
        ],
        fecha="Sun, 06 Dec 2026 18:45:00 -0300",
    )
    reenvio.replace_header(
        "Subject",
        "Fwd: LISTA DE PRECIOS DE PRECIOS ACTUALIZADOS GLOBAL PHARMA 04-12-2026",
    )
    s = scraper(monkeypatch, [reenvio], datetime(2026, 12, 4, 5, 0, tzinfo=UTC))
    assert len(s._extraer()) == 1100


def scraper(monkeypatch, mensajes, ultima):
    monkeypatch.setenv("GP_CORREO_USER", "u@gmail.com")
    monkeypatch.setenv("GP_CORREO_APP_PASSWORD", "abcd efgh")
    s = GlobalPharmaCorreoScraper()
    monkeypatch.setattr(s, "_correos_recientes", lambda: mensajes)
    monkeypatch.setattr(s, "_ultima_carga", lambda: ultima)
    return s


def test_no_carga_si_el_correo_ya_se_cargo(monkeypatch):
    s = scraper(monkeypatch, [correo()], datetime(2026, 12, 3, 14, 0, tzinfo=UTC))
    assert s._extraer() == []
    assert s.sin_novedades is True


def test_sin_correos_es_sin_novedades(monkeypatch):
    s = scraper(monkeypatch, [], None)
    assert s._extraer() == []
    assert s.sin_novedades is True


def test_carga_el_correo_mas_nuevo_del_remitente_correcto(monkeypatch):
    nuevo = excel([fila(str(7800000000000 + i)) for i in range(1200)])
    viejo = excel([fila("7800000000017")])
    mensajes = [
        correo(
            adjuntos=[("STOCK 02.xlsx", viejo)], fecha="Wed, 02 Dec 2026 21:55:00 -0300"
        ),
        correo(
            adjuntos=[("STOCK 03.xlsx", nuevo)], fecha="Thu, 03 Dec 2026 10:48:00 -0300"
        ),
        correo(
            remitente="falso@gmail.com",
            adjuntos=[("STOCK.xlsx", viejo)],
            fecha="Fri, 04 Dec 2026 10:00:00 -0300",
        ),
    ]
    s = scraper(monkeypatch, mensajes, datetime(2026, 12, 3, 1, 0, tzinfo=UTC))
    registros = s._extraer()
    assert len(registros) == 1200
    assert s.sin_novedades is False


def test_rechaza_un_excel_incompleto(monkeypatch):
    mensajes = [correo(adjuntos=[("STOCK 03.xlsx", excel([fila("7800000000017")]))])]
    s = scraper(monkeypatch, mensajes, None)
    with pytest.raises(RuntimeError):
        s._extraer()
