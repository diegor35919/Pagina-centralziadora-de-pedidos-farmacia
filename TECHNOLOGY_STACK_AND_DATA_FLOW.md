# 🏗️ Complete Software Architecture, Data Flow & Technology Stack

This document gives you an exhaustive breakdown of the entire platform: **what every technology does**, **why it was chosen**, and **how data flows end-to-end** from wholesale pharmaceutical distributors into the pharmacist's browser.

---

## 🗺️ Part 1: High-Level System Architecture

The platform is divided into **Three Distinct Tiers**:
1. **The Ingestion Pipeline (Data Engineering / Python ETL)**: Pulls, cleans, standardizes, and saves catalog data.
2. **The Central Data Store (Supabase / PostgreSQL)**: Unifies all products and provider offers with relational integrity.
3. **The Web Platform (Next.js 16 + React 19 + TypeScript)**: Queries, compares, sorts, and renders the lowest prices in real time.

```mermaid
flowchart TD
    subgraph TIER1["Tier 1: Ingestion Pipeline (Python ETL)"]
        direction TB
        P1["Mediven B2B Portal<br>(Port 8890 API / HTML)"]
        P2["Future Provider: Socofar"]
        P3["Future Provider: Novofarma"]
        
        EXTRACT["Extraction Engine<br>(Requests API / Playwright Browser)"]
        TRANSFORM["Pandas Normalization Engine<br>(Currency clean, EAN validate, deduplicate)"]
        LOAD["Batch Upsert Engine<br>(Chunks of 500 records)"]
        
        P1 --> EXTRACT
        P2 -.-> EXTRACT
        P3 -.-> EXTRACT
        EXTRACT --> TRANSFORM
        TRANSFORM --> LOAD
    end

    subgraph TIER2["Tier 2: Unified Data Warehouse (Supabase / PostgreSQL)"]
        direction TB
        DB_PROD[("Table: productos<br>(Master catalog by EAN)")]
        DB_PROV[("Table: proveedores<br>(Distributor directory)")]
        DB_PP[("Table: producto_proveedor<br>(Price, stock, timestamp)")]
        
        LOAD -->|"Upsert products"| DB_PROD
        LOAD -->|"Upsert prices & stock"| DB_PP
        DB_PROD --- DB_PP
        DB_PROV --- DB_PP
    end

    subgraph TIER3["Tier 3: Presentation & Comparison Engine (Next.js 16)"]
        direction TB
        SSR["Server Component & Server Actions<br>(page.tsx / actions.ts)"]
        POSTGREST["Supabase Server Client<br>(Inner Joins & Sorting)"]
        REACT_CLIENT["Interactive Client UI<br>(CotizadorClient + ResultsTable)"]
        USER["Pharmacist / User Browser<br>(Desktop & Mobile)"]

        USER -->|"1. Search query or URL"| SSR
        SSR -->|"2. Query with joins"| POSTGREST
        POSTGREST -->|"3. SQL Query"| DB_PP
        DB_PP -->|"4. Ordered rows"| POSTGREST
        POSTGREST -->|"5. Clean JSON"| SSR
        SSR -->|"6. Streamed HTML + React hydration"| REACT_CLIENT
        REACT_CLIENT -->|"7. View lowest price 🏆"| USER
    end
```

---

## 🔄 Part 2: Step-by-Step Data Flow

### Flow A: The Daily Data Sync (Ingestion Flow)

How 11,963 medicine prices enter the system:

```mermaid
sequenceDiagram
    autonumber
    participant Distributor as Mediven B2B Backend
    participant Scraper as scraper_mediven.py
    participant Pandas as Pandas DataFrame
    participant Supabase as PostgreSQL Database

    Scraper->>Distributor: GET /api/Orders/GetOrderInventory (Headers: Origin/Referer)
    Distributor-->>Scraper: Returns 5.2 MB JSON (11,963 raw medicine records)
    
    Note over Scraper,Pandas: Phase 2: Data Normalization
    Scraper->>Pandas: Load raw list into DataFrame
    Pandas->>Pandas: Clean currency strings ($12.345,00 -> 12345.00)
    Pandas->>Pandas: Assign synthetic IDs to items without barcode (e.g. MED-37286)
    Pandas->>Pandas: Validate barcodes (VARCHAR 50) and active prices (> 0)
    Pandas->>Pandas: Deduplicate rows (keep lowest price if identical barcode exists)

    Note over Pandas,Supabase: Phase 3: Batch Upsert (24 batches of 500)
    loop Every 500 products
        Pandas->>Supabase: UPSERT into 'productos' (barcode, nombre_comercial)
        Supabase-->>Pandas: 500 rows confirmed
        Pandas->>Supabase: UPSERT into 'producto_proveedor' (barcode, id_prov, precio_final, stock)
        Supabase-->>Pandas: 500 prices updated
    end
```

1. **Extraction**:
   - The script `etl/scraper_mediven.py` calls Mediven's backend API on port `8890`.
   - If Mediven changes its network policies, a **Playwright Chromium headless browser** launches automatically as a fallback to log in and intercept the network response directly.
2. **Transformation**:
   - Standardizes disparate field names into canonical names: `barcode`, `nombre_comercial`, `precio_final`, `stock`.
   - Cleans dirty currency formats (converting string representations into clean IEEE 754 floating-point decimals).
   - Generates deterministic fallback identifiers for products lacking official manufacturer barcodes (`MED-{ID}`).
3. **Loading**:
   - Executes batch `UPSERT` operations (`ON CONFLICT DO UPDATE`) in chunks of 500 items to avoid payload throttling and gateway timeouts.

---

### Flow B: The User Search Lifecycle (Query & Compare Flow)

What happens from the millisecond a pharmacist types a drug name to the moment the table renders:

```mermaid
sequenceDiagram
    autonumber
    actor User as Pharmacist
    participant UI as SearchBar.tsx
    participant State as CotizadorClient.tsx
    participant Server as Server Action (actions.ts)
    participant PostgREST as Supabase Server SDK
    participant PG as PostgreSQL Database

    User->>UI: Types "paracetamol" and presses Enter
    
    alt Browser Full Navigation (or direct link /?termino=paracetamol)
        UI->>Server: HTTP GET /?termino=paracetamol
        Server->>PostgREST: buscarProductos("paracetamol")
    else Client-Side SPA Interaction
        UI->>State: onBuscar("paracetamol")
        State->>State: Set status: "loading" & update URL history
        State->>Server: Server Action RPC (POST / with Next-Action)
    end

    Server->>PostgREST: Execute Join Query
    PostgREST->>PG: SELECT pp.*, p.nombre_comercial, prov.nombre <br/>FROM producto_proveedor pp <br/>INNER JOIN productos p ON pp.barcode = p.barcode <br/>INNER JOIN proveedores prov ON pp.id_proveedor = prov.id_proveedor <br/>WHERE p.nombre_comercial ILIKE '%paracetamol%' <br/>ORDER BY pp.precio_final ASC
    PG-->>PostgREST: 11 rows returned (ordered from $200 up to $2.225)
    PostgREST-->>Server: Formatted data array
    Server-->>State: Success response with typed records
    State->>State: Set status: "success", render ResultsTable
    State->>User: Displays comparison table, highlighting $200 as "🏆 Mejor"
```

---

## 🛠️ Part 3: Technologies Used & Why They Were Chosen

| Technology | Category | Role in this Project | Why This Was Chosen Over Alternatives |
| :--- | :--- | :--- | :--- |
| **Python 3.12** | Backend / ETL Runtime | Runs extraction, data cleaning, and synchronization pipelines. | Industry standard for data manipulation, web scraping, and data wrangling. |
| **Pandas** | Data Processing | Cleans arrays of dictionaries, converts currency types, handles deduplication, and formats batches. | Writing raw Python loops for 12,000+ rows is slow and error-prone. Pandas performs vectorized C-level transformations in milliseconds. |
| **Requests** | HTTP Networking | Performs fast REST API requests to distributor inventory endpoints. | Ultra-lightweight, zero overhead, retrieves 12,000 JSON records in under 2 seconds. |
| **Playwright** | Browser Automation | Fallback engine that drives headless Chromium when distributor portals require JavaScript execution or visual login. | Superior to legacy Selenium: faster, async native, auto-waits for elements, intercepts network XHR seamlessly. |
| **PostgreSQL 15** | Relational Database | Houses the normalized data: `productos`, `proveedores`, and `producto_proveedor`. | Relational integrity (Foreign Keys, Unique constraints) is essential for price comparisons across multiple suppliers. |
| **Supabase** | Backend-as-a-Service | Provides managed PostgreSQL, authentication, and the instant PostgREST API layer. | Eliminates manual server provisioning; gives instant, secure REST APIs over PostgreSQL with connection pooling. |
| **Next.js 16** | Web Framework | Fullstack framework hosting Server Components, Server Actions, and SSR streaming. | Blends Server-Side Rendering (fast initial loads, SEO, progressive enhancement) with instant Client-Side interactivity. |
| **React 19** | UI Library | Component-based user interface management (`useState`, `useTransition`, `useRef`). | Modern React concurrency features allow smooth state transitions without freezing the UI during background searches. |
| **TypeScript 5** | Language / Type System | Strictly types data models from database responses down to visual props. | Prevents runtime `null`/`undefined` bugs, enforces contract integrity between the database and UI components. |
| **Tailwind CSS v4** | UI Styling | Utility-first styling engine compiled with Turbopack. | Zero runtime CSS overhead, rapid responsive layout development, clean badges and visual hierarchy. |
| **Turbopack** | Build Engine / Bundler | Next.js's high-speed Rust-based build and Hot Module Replacement (HMR) tool. | 10x faster local compilation and builds compared to Webpack. |

---

## 🧠 Part 4: Mental Models You Must Retain

### 1. The Universal Pivot: Barcode (EAN)
Medicine descriptions are messy: one distributor calls it `"PARACETAMOL COM 500 MG X 16 CHILE"`, another might call it `"PARACETAMOL 500MG 16COMP LAB CHILE"`.
- You cannot reliably match medicines by string name alone.
- **The EAN Barcode is the single source of truth**. Every manufacturer registers a unique barcode per presentation. By joining on `barcode`, your system guarantees you are comparing the exact same box of medicine across 10 different suppliers.

### 2. The Adapter Pattern for Future Distributors
When you onboard a second distributor (e.g. *Socofar*) or a third (e.g. *Novofarma*):
- You **do not** touch the database schema.
- You **do not** touch the Next.js frontend.
- You only write one new script: `etl/scraper_socofar.py`.
- As long as that script outputs the 4 canonical columns:
  1. `barcode`
  2. `nombre_comercial`
  3. `precio_final`
  4. `stock`
  The rest of your entire platform handles the comparison automatically.

### 3. Server Actions & Progressive Enhancement
By implementing both **Server-Side Rendering (`searchParams`)** and **Client-Side transitions (`useTransition`)**, your software achieves industrial resilience:
- If a user opens a shared link (`/?termino=ibuprofeno`), it renders immediately from the server.
- If a user types and hits search in an active browser tab, it updates smoothly without a page flicker.
- Even if client-side JavaScript is slow to load on a mobile network, the browser falls back to native HTTP GET submission and renders 100% of the results.

---
*Created for the B2B Pharmacy Quotation Platform.*
