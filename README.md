# 🎓 Sistema de Control de Asistencia y Servicio Social (RBAC)

Sistema integral y moderno para el registro, monitoreo y gestión de horas de servicio social con control de acceso basado en roles (**RBAC**), validación criptográfica mediante códigos QR dinámicos rotativos y sincronización reactiva en tiempo real.

---

## 🏗️ Arquitectura Híbrida del Sistema

El sistema implementa una arquitectura desacoplada y resiliente:

* **Backend Servidor:** Node.js + Express.js para la API REST y endpoints de autenticación/gestión.
* **Sincronización en Tiempo Real:** Socket.io para actualización instantánea de turnos, tableros y notificaciones en dispositivos móviles sin recarga.
* **Capa de Persistencia Nube:** Supabase Cloud PostgreSQL (acceso vía `@supabase/supabase-js` con políticas RLS y Service Role).
* **Seguridad & Tokenización:** Tokens JWT sin estado (stateless) para sesiones y HMAC-SHA256 con ventana de tiempo para códigos QR rotativos contra falsificaciones.
* **Frontend Web Responsive:** HTML5, CSS3 (diseño Bento pastel / Glassmorphism) y JavaScript nativo optimizado para pantallas y dispositivos móviles.

```
                    ┌──────────────────────────────────────────────┐
                    │               Alumnos / Celular             │
                    │      (/registro.html - Escaneo QR Móvil)     │
                    └──────────────────────┬───────────────────────┘
                                           │ HTTPS / WSS
                                           ▼
┌───────────────────────────┐      ┌───────────────────────────────┐
│     Pantalla / Kiosco     │◄────►│       Node.js Express API     │
│   (/qr.html - QR Dinámico)│ WSS  │        + Socket.io Core       │
└───────────────────────────┘      └──────────────┬────────────────┘
                                                  │ HTTPS / WSS
                                           ▲      │
                                           │      ▼
                    ┌──────────────────────┴───────────────────────┐
                    │            Dashboard Administrativo          │
                    │   (/dashboard.html - Monitoreo & Acciones)   │
                    └──────────────────────┬───────────────────────┘
                                           │ Service Role / TLS
                                           ▼
                    ┌──────────────────────────────────────────────┐
                    │       Supabase Cloud (PostgreSQL DB)         │
                    └──────────────────────────────────────────────┘
```

---

## 👥 Control de Acceso Basado en Roles (RBAC)

El acceso al sistema está restringido a través de 3 perfiles jerárquicos:

| Rol | Nivel | Permisos y Alcance |
| :--- | :---: | :--- |
| **`ADMIN`** | Nivel 3 | **Control Total:** Acceso a bitácora de auditoría histórica, gestión integral de usuarios (crear/eliminar operadores), edición manual de alumnos, concesión de justificantes/permisos, configuración y cortes extraordinarios. |
| **`OPERATOR`** | Nivel 2 | **Gestión Operativa:** Alta y modificación de alumnos, ajuste de horas acumuladas/metas, aprobación o rechazo de solicitudes de turno (1h - 8h), acreditación de justificantes, extensión y cierre manual de turnos. Sin acceso a bitácora ni gestión de credenciales de otros usuarios. |
| **`VISUALIZER`** | Nivel 1 | **Solo Lectura / Pantalla de Monitoreo:** Diseñado para terminales y pantallas de supervisión en tiempo real. Visualiza métricas, turnos activos y padrón general de alumnos sin habilitar botones de mutación ni acciones administrativas. |

---

## 📁 Estructura del Proyecto y Endpoints Principales

### Estructura de Directorios

```
.
├── Dockerfile                  # Imagen de contenedor para Node.js 20 Alpine en producción
├── docker-compose.yml          # Orquestación de contenedor local/on-premise (puerto 3005)
├── .dockerignore               # Filtro de archivos excluidos en la construcción de imágenes
├── server.js                   # Servidor principal Express + Socket.io + Lógica RBAC
├── package.json                # Manifiesto de dependencias y scripts de ejecución
├── render.yaml                 # Manifiesto de despliegue cloud en Render
├── public/                     # Interfaces web de cara al usuario y administrador
│   ├── login.html              # Portal de acceso seguro (JWT stateless)
│   ├── dashboard.html          # Panel de control interactivo con roles dinámicos
│   ├── qr.html                 # Pantalla para proyección del código QR dinámico
│   └── registro.html           # Registro móvil del alumno con geolocalización y chime
```

### Endpoints Principales de la Aplicación

| Ruta Web | Propósito |
| :--- | :--- |
| `GET /login.html` | Pantalla de inicio de sesión para operadores, administradores y visualizadores. |
| `GET /dashboard.html` | Tablero de mando con monitoreo en tiempo real, gestión de sesiones, tiempos extras y alumnos. |
| `GET /qr.html` | Pantalla de proyección pública del QR rotativo de 30 segundos para escaneo presencial. |
| `GET /registro.html` | Interfaz móvil para que el alumno ingrese matrícula o confirme su turno tras escanear el QR. |

### API REST Seleccionada

* `POST /api/auth/login`: Autenticación con credenciales y entrega de JWT (30 días).
* `GET /api/auth/me`: Validación de sesión actual y rol del usuario.
* `GET /api/dashboard-data`: Consulta consolidada de sesiones activas, tiempo extra y lista de alumnos.
* `GET /api/qr-token`: Emisión de token temporal para el código QR rotativo.
* `POST /api/register-scan`: Registro de turno por escaneo con token HMAC válido.
* `POST /api/sessions/:id/extra-hours`: Asignación de tiempo extra al turno del alumno.
* `POST /api/sessions/:id/complete`: Conclusión manual de turno y acreditación de horas.
* `POST /api/students/:id/permissions`: Registro de justificantes y horas autorizadas.
* `GET /api/admin/audit-logs`: Acceso a la bitácora de auditoría (exclusivo `ADMIN`).

---

## ⚙️ Variables de Entorno Requeridas (`.env`)

Crea un archivo `.env` en la raíz del proyecto antes de iniciar el sistema:

```env
# Puerto local / contenedor
PORT=3005

# Modo de ejecución
NODE_ENV=production

# Conexión con Supabase PostgreSQL
SUPABASE_URL=https://<tu-proyecto>.supabase.co
SUPABASE_ANON_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...

# Criptografía y Seguridad
HMAC_SECRET=clave_secreta_super_segura_para_firmado_de_tokens
```

---

## 🚀 Opciones de Despliegue

### Opción A: Despliegue en Contenedores Docker (Recomendado)

El sistema incluye una configuración optimizada con **Node.js 20 Alpine**, ejecutado bajo un usuario sin privilegios de root (`node`) y con soporte nativo para `docker-compose`.

1. **Construir y levantar el contenedor en segundo plano:**
   ```bash
   docker compose up -d --build
   ```

2. **Verificar el estado del servicio y healthcheck:**
   ```bash
   docker compose ps
   docker compose logs -f control-servicio-social
   ```

3. **Detener el servicio:**
   ```bash
   docker compose down
   ```

Acceso al servicio: `http://localhost:3005` (o IP del host).

---

### Opción B: Despliegue On-Premise en Servidor SOA con Salida Segura (Tailscale Funnel)

Para entornos locales o servidores internos en infraestructura institucional (Servidor SOA) con acceso público cifrado y sin necesidad de abrir puertos en el router perimetral:

1. **Configuración del servicio en el Servidor SOA:**
   Asegurar que el contenedor o proceso Node esté ejecutándose en el puerto interno `3005`:
   ```bash
   PORT=3005 node server.js
   # O vía Docker Compose:
   docker compose up -d
   ```

2. **Publicación mediante Tailscale Funnel en el puerto 10000:**
   ```bash
   # Habilitar el túnel seguro hacia el puerto local 3005
   tailscale funnel --bg 10000 tcp://127.0.0.1:3005
   ```

3. **URL de Acceso Seguro Oficial:**
   ```
   https://soa.tailb948ee.ts.net:10000
   ```
   *Esta URL proporciona terminación TLS automática y comunicación segura punto a punto.*

---

### Opción C: Despliegue Cloud en Render (Fallback)

El proyecto incluye el archivo `render.yaml` listo para desplegar como Web Service en la infraestructura de Render:

1. Conecta el repositorio de GitHub en el panel de **Render**.
2. Selecciona **New +** > **Blueprint** y apunta al archivo `render.yaml`.
3. Configura en el dashboard de Render las variables de entorno marcadas como sensibles (`SUPABASE_SECRET_KEY` y `HMAC_SECRET`).
4. El servicio ejecutará automáticamente:
   * **Build Command:** `npm install`
   * **Start Command:** `node server.js`

---

## 🔒 Buenas Prácticas de Seguridad Implementadas

* **Principio de Mínimo Privilegio:** Ejecución del contenedor bajo el usuario `node:node` (no root).
* **Rotación Criptográfica:** Los códigos QR expiran cada 30 segundos para evitar clonación o capturas compartidas por mensajería.
* **Auto-cierre a Medianoche:** Tareas cronometradas de fondo que concluyen automáticamente turnos huérfanos a las 12:00 AM para prevenir bloqueos de asistencia.
* **Auditoría Centralizada:** Registro inmutable en la tabla `audit_logs` de todas las acciones sensibles realizadas por operadores y administradores.
