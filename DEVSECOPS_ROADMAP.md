# 🛡️ Roadmap DevSecOps: Calidad, Seguridad y Automatización

Guía práctica y concisa de las herramientas esenciales para asegurar pipelines de datos, web scraping y aplicaciones fullstack antes del despliegue en nube.

---

## 1. Auditoría de Código y Análisis Estático (SAST & Linters)

| Herramienta | Capa | Propósito Principal |
| :--- | :--- | :--- |
| **Ruff** | Python | Linter y formateador ultrarrápido (Rust). Reemplaza Flake8, Black e Isort en milisegundos. |
| **Bandit** | Python | SAST especializado en detectar vulnerabilidades en el AST (ej. `verify=False`, inyecciones, deserialización insegura). |
| **Semgrep** | Multi-lenguaje | Reglas semánticas avanzadas para TypeScript, Python y SQL. |
| **ESLint + Biome** | TypeScript / JS | Calidad de código, prevención de fugas de memoria y patrones reactivos inseguros. |
| **Hadolint** | Docker | Auditor de buenas prácticas y seguridad en `Dockerfile` (ej. evitar usuario `root`). |

---

## 2. Gestión Segura de Credenciales y Secretos (Anti-Leak)

| Herramienta | Momento | Propósito Principal |
| :--- | :--- | :--- |
| **Gitleaks** | Pre-commit / CI | Bloquea commits o pull requests que contengan JWTs, tokens de Supabase, API keys o passwords. |
| **TruffleHog** | CI / Auditoría | Escaneo profundo del historial git para detectar credenciales expuestas en ramas antiguas. |
| **pre-commit** | Local | Hook que ejecuta `gitleaks` y `ruff` antes de permitir un `git commit`. |
| **GitHub Secrets / Doppler** | Nube | Inyección de secretos en tiempo de ejecución (`env`) sin almacenarlos nunca en código plano. |

---

## 3. Seguridad de Dependencias y Cadena de Suministro (SCA)

| Herramienta | Ecosistema | Propósito Principal |
| :--- | :--- | :--- |
| **pip-audit** | Python | Cruza `requirements.txt` con la base de datos de vulnerabilidades conocidas (CVE/OSV). |
| **npm audit** | Node.js | Identifica paquetes vulnerables en `node_modules` y `package-lock.json`. |
| **Trivy** | Contenedores | Escaneo de imágenes Docker y paquetes del sistema operativo base. |
| **Dependabot** | Repositorio | Alertas automáticas y PRs de parches de seguridad ante nuevos CVEs. |

---

## 4. Pruebas Automatizadas y Calidad de Integración

| Herramienta | Tipo | Propósito Principal |
| :--- | :--- | :--- |
| **Pytest** | Unit / Integration | Validación de normalizadores de catálogo, esquemas de datos y lógica ETL. |
| **Playwright** | E2E / Scraping | Automatización con tracing de fallos (`trace.zip`) y capturas de pantalla forenses. |
| **GitHub Actions** | CI/CD | Orquestación de compuertas de seguridad (*Security Gates*) que bloquean despliegues fallidos. |

---

## 🚀 Flujo de Trabajo DevSecOps Recomendado

```mermaid
flowchart LR
    Dev[Desarrollador] -->|pre-commit: Ruff + Gitleaks| GitCommit[Commit Local Seguro]
    GitCommit -->|git push| GHAction[GitHub Actions CI]
    subgraph CI_Security_Gate [Compuerta de Seguridad Bloqueante]
        GHAction --> Gitleaks[1. Scan Secretos]
        GHAction --> SAST[2. SAST: Ruff + Bandit]
        GHAction --> SCA[3. SCA: pip-audit + npm audit]
    end
    CI_Security_Gate -->|Todo OK| CloudDeploy[Deploy / Ejecución en Nube]
    CI_Security_Gate -->|Fallo| Block[❌ Bloqueo Inmediato]
```
