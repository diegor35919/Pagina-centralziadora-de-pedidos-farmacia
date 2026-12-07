---
description: Corre todas las compuertas de calidad locales antes de abrir un PR
---

Corre las verificaciones en este orden y **no sigas si una falla** — arréglala primero
y vuelve a correr desde el principio.

```bash
npx tsc --noEmit
npm run lint
npm test
.venv/bin/ruff check etl
.venv/bin/ruff format --check etl
.venv/bin/python -m pytest etl/tests -q
npm run build
```

Luego revisa a mano, solo si el diff las toca:

- ¿Alguna Server Action nueva o modificada sin `obtenerUsuarioAutorizado()`?
- ¿Alguna clave o credencial en el diff? ¿Algún `NEXT_PUBLIC_` nuevo que no deba ser público?
- ¿Editaste una migración SQL ya aplicada en vez de crear una nueva?
- ¿Tocaste el reparto de pedidos (`src/lib/pedido.ts`) o el stock en vivo? Dilo en el resumen.
- ¿Un test nuevo en `src/lib/*.test.ts` quedó fuera del array `files` de `tsconfig.test.json`?

Al final, entrega un resumen de una línea por verificación y la lista de lo que
quedó pendiente, si algo quedó.