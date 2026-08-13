# La Boda de Paula y Alejandro — web para subir fotos

Web de una sola página donde los invitados escanean un QR, pulsan **Subir fotos** y
sus fotos llegan directamente a la carpeta de Google Drive de los novios.
Sin cuentas, sin registro, sin instalar nada.

```
Invitado → Web pública → Backend autenticado → Google Drive → Carpeta de la boda
```

- **Página del invitado:** `/` — invitación, foto de la pareja y un botón.
- **Panel privado:** `/admin` — conexión con Drive, carpeta, prueba de subida,
  estadísticas y generador de QR. Protegido con contraseña y `noindex`.

---

## 1. Puesta en marcha en local

```bash
cd wedding-site
npm install
cp .env.example .env.local     # y rellena los valores (ver §2)
npm run dev                    # http://localhost:3000
```

¿Quieres ver el flujo completo sin tocar Google todavía?

```bash
npm run dev:mock   # http://localhost:3111  ·  contraseña del panel: clave-de-prueba
```

Levanta la web contra un Google simulado; las fotos "subidas" aparecen en
`.e2e/drive/`. Sirve para revisar diseño, subidas múltiples, progreso y errores.

### Comprobación automática de todo el circuito

```bash
npm run e2e
```

Arranca la app con el Google simulado y verifica, con archivos reales:
subida por proxy, subida reanudable directa, nombres únicos, integridad de los
bytes, rechazo de archivos falsos o demasiado grandes, límite de archivos,
protección del panel, prueba de subida del admin, generación del QR y
estadísticas. Debe terminar con `28/28 comprobaciones correctas`.

---

## 2. Variables de entorno

Copia `.env.example`. Las imprescindibles:

| Variable | Para qué sirve |
| --- | --- |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Cliente OAuth de Google Cloud (§3). |
| `GOOGLE_REDIRECT_URI` | Debe coincidir *exactamente* con el de Google Cloud. |
| `NEXT_PUBLIC_SITE_URL` | URL pública; es la que se codifica en el QR. |
| `SESSION_SECRET` | Firma la cookie del panel y cifra el refresh token. `openssl rand -base64 48`. |
| `ADMIN_PASSWORD` | Contraseña del panel `/admin`. |

Opcionales más útiles: `GOOGLE_REFRESH_TOKEN` y `GOOGLE_DRIVE_FOLDER_ID`
(despliegue sin disco, §6), `MAX_FILE_SIZE_MB`, `MAX_FILES_PER_UPLOAD`,
`NEXT_PUBLIC_COUPLE_PHOTO`, `NEXT_PUBLIC_WEDDING_DATE`.

**Nunca** pongas estos valores en el código ni los subas a git: `.env*` ya está
en `.gitignore`, y ninguna de estas variables (salvo las `NEXT_PUBLIC_*`, que no
son secretas) llega al navegador.

---

## 3. Configurar Google Cloud Console

1. Entra en <https://console.cloud.google.com/> con la cuenta de Google **que va
   a guardar las fotos** y crea un proyecto, por ejemplo *Boda Paula y Alejandro*.
2. **APIs y servicios → Biblioteca →** busca *Google Drive API* → **Habilitar**.
3. **APIs y servicios → Pantalla de consentimiento de OAuth**:
   - Tipo de usuario: **Externo**.
   - Nombre de la app, correo de asistencia y correo del desarrollador.
   - En **Permisos**, añade únicamente
     `https://www.googleapis.com/auth/drive.file`.
   - En **Usuarios de prueba**, añade el correo de la cuenta de los novios.
   - Puedes dejar la app en modo *Prueba*: con el usuario de prueba añadido
     funciona sin verificación de Google (ver §7).
4. **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de
   OAuth → Aplicación web**:
   - *Orígenes autorizados de JavaScript:* `https://tudominio.com`
     (y `http://localhost:3000` para desarrollo).
   - *URIs de redirección autorizados:*
     `https://tudominio.com/api/admin/drive/callback`
     (y `http://localhost:3000/api/admin/drive/callback`).
5. Copia el **ID de cliente** y el **secreto** a tus variables de entorno.

### Por qué solo pedimos `drive.file`

`drive.file` da acceso **exclusivamente a los archivos y carpetas que crea esta
web**. La app no puede leer, modificar ni ver el resto del Drive de los novios.
Es el permiso mínimo que permite subir fotos y, además, evita la verificación
larga de Google que exigen los permisos amplios.

Consecuencia práctica: **la carpeta de la boda debe crearse desde el panel**
(botón *Crear carpeta*). Si quieres usar una carpeta que ya existía, define
`GOOGLE_OAUTH_SCOPE=https://www.googleapis.com/auth/drive` y vuelve a conectar
— pero eso da acceso a todo el Drive y Google puede pedir verificación.

---

## 4. Conectar el Drive de los novios (flujo del organizador)

1. Abre `/admin` e introduce `ADMIN_PASSWORD`.
2. **Conectar Google Drive** → inicia sesión con la cuenta de los novios y acepta.
   - En modo *Prueba* Google muestra un aviso de "app no verificada":
     *Configuración avanzada → Ir a (tu app)*.
3. **Crear carpeta** → por defecto *Fotos de la Boda — Paula & Alejandro*.
   (O **Ver carpetas disponibles** y pulsar *Usar* en una creada antes.)
4. **Probar subida** → sube una imagen real generada al vuelo. Ábrela en Drive
   con *Ver en Drive* para confirmar que aparece en la carpeta correcta.
5. **Código QR** → previsualiza, descarga el PNG (1024 px o alta resolución para
   imprenta) o el SVG vectorial, y copia el enlace público.

Todo listo: imprime el QR para las mesas, la señalética o el minutario.

---

## 5. Qué ve el invitado

`/` → título, foto de la pareja, frase romántica y **Subir fotos** → selector
nativo del móvil → miniaturas con nombre, tamaño y opción de quitar → **Subir
fotos** → barra de progreso con *X de Y* → **¡Fotos subidas! ❤️**.

Si algo falla, ve un mensaje amable (*«Algo salió mal 😢 No pudimos subir
algunas fotos»*) y un botón **Intentar de nuevo** que reintenta solo las que
fallaron. Los detalles técnicos se registran en el servidor y se resumen en el
panel; el invitado nunca ve un código HTTP ni una palabra sobre OAuth.

---

## 6. Despliegue

Funciona en cualquier plataforma que ejecute Next.js 15 en Node.

### Vercel (recomendado)

1. Importa el repositorio y marca `wedding-site` como *Root Directory*.
2. Añade las variables de entorno de §2 (`NEXT_PUBLIC_SITE_URL` con el dominio
   final, `GOOGLE_REDIRECT_URI` con `https://tudominio.com/api/admin/drive/callback`).
3. Añade el dominio propio (p. ej. `www.bodapaulayalejandro.com`) y actualiza el
   redirect URI en Google Cloud.
4. **Importante — disco efímero:** en serverless el fichero de configuración se
   borra en cada despliegue. Después de conectar Drive una vez, abre
   *Panel → Guardar la conexión en variables → Mostrar refresh token* y copia
   `GOOGLE_REFRESH_TOKEN`, `GOOGLE_DRIVE_FOLDER_ID` y `GOOGLE_DRIVE_FOLDER_NAME`
   a las variables de entorno de Vercel. Con eso la conexión es permanente.
   (Alternativa: define `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` y
   la configuración y las estadísticas se guardan en Redis.)

### Railway / Render / VPS

Igual, pero con disco persistente: basta con montar un volumen y apuntar
`DATA_DIR` a él (por ejemplo `/data`). No hacen falta variables de token.

---

## 7. Límites reales que conviene conocer

Nada de esto está simulado; son restricciones de Google o de las plataformas.

- **Tamaño de petición en serverless.** Vercel corta las peticiones a los
  ~4,5 MB, y una foto de móvil pesa más. Por eso el camino principal **no**
  manda los bytes por el servidor: el backend abre una *sesión reanudable* en
  Drive y el navegador sube el archivo directo a Google. La URL de esa sesión es
  de un solo uso, no contiene ningún token y solo permite escribir ese archivo
  concreto en la carpeta indicada, así que el invitado sigue sin ver Google.
  Si esa vía falla (proxy corporativo, CORS bloqueado), el archivo se reintenta
  por `/api/upload`, que sí lo relaya desde el servidor — ahí sí aplica el límite
  de la plataforma. Con `UPLOAD_MODE=proxy` se fuerza siempre el relay.
- **Duración de la función.** La ruta de relay declara `maxDuration = 60`. En el
  plan gratuito de Vercel el máximo es menor; con la vía directa da igual,
  porque el servidor solo abre la sesión.
- **App sin verificar.** Con la pantalla de consentimiento en modo *Prueba*, el
  refresh token puede caducar a los 7 días. Para una boda suele bastar
  (conecta el día antes), pero si quieres tranquilidad, publica la app
  (*Publicar aplicación*): con el permiso `drive.file` Google no exige la
  revisión larga que sí piden los permisos amplios.
- **Cuota de Drive.** Las fotos ocupan el almacenamiento de la cuenta de los
  novios. 15 GB gratis dan para unas 3.000–5.000 fotos de móvil; si esperas más,
  conviene un plan de Google One.
- **Límite de subida por archivo.** `MAX_FILE_SIZE_MB` (25 MB por defecto) cubre
  fotos y clips cortos. Para vídeos largos, súbelo, pero recuerda que el relay
  de emergencia seguirá limitado por la plataforma.
- **Validación de contenido.** El servidor comprueba los primeros bytes de cada
  archivo (no la extensión ni el tipo declarado). En la vía directa recibe esos
  bytes en la petición previa: un cliente malicioso podría mentir y subir otra
  cosa dentro de un archivo con nombre de foto. Mitigado con límite de tamaño,
  límite por IP y carpeta privada; si te preocupa, usa `UPLOAD_MODE=proxy`, que
  inspecciona el archivo completo en el servidor.
- **Rate limit en memoria.** Frena el abuso desde un móvil, pero se reinicia en
  cada instancia nueva. Para un límite estricto, pon un WAF delante.

---

## 8. Seguridad

- Ningún secreto llega al navegador: cliente, secreto y tokens viven solo en el
  servidor. El refresh token se guarda cifrado con AES-256-GCM (clave derivada
  de `SESSION_SECRET`).
- `/admin` y `/api/admin/*` exigen una cookie de sesión firmada (HttpOnly,
  SameSite=Lax, 8 h). El login tiene freno de fuerza bruta (8 intentos por IP
  cada 15 min) y compara la contraseña en tiempo constante.
- OAuth con parámetro `state` de un solo uso contra CSRF.
- Subidas: tipo real por *magic bytes*, tamaño máximo, número máximo de archivos,
  límite por IP, nombres saneados y únicos (`IMG_1234_20260815_142355_a83f.jpg`,
  así dos invitados con la misma foto no se pisan).
- El QR codifica siempre `NEXT_PUBLIC_SITE_URL` (la página pública), nunca
  `/admin`. `robots.txt` y la cabecera `X-Robots-Tag` bloquean la indexación del
  panel.
- Los invitados no reciben ningún permiso sobre la carpeta: siguen sin poder
  verla ni entrar en el Drive de los novios.

---

## 9. Personalizar

- **Foto de la pareja:** deja `public/images/paula-y-alejandro.jpg`
  (vertical 3:4, <400 KB). Sin ese archivo se muestra un marcador con el
  monograma «P & A». Ver `public/images/README.md`.
- **Textos:** `src/app/page.tsx`.
- **Colores y tipografías:** bloque `@theme` de `src/app/globals.css`
  (crema, beige, rosa empolvado, tinta marrón) y `src/app/layout.tsx`
  (Cormorant Garamond + Inter).
- **Fecha en el encabezado:** `NEXT_PUBLIC_WEDDING_DATE="15 · agosto · 2026"`.

Accesibilidad y rendimiento ya cubiertos: HTML semántico, foco visible, panel
con `role="dialog"`, trampa de foco y cierre con `Esc`, barra de progreso con
`aria-*`, botones de al menos 44 px, respeto de `prefers-reduced-motion`, cero
librerías de UI y ~107 kB de JS en la primera carga.

---

## 10. Estructura

```
wedding-site/
├── src/app/
│   ├── page.tsx                     Página del invitado
│   ├── layout.tsx, globals.css      Tipografías y sistema visual
│   ├── admin/                       Panel privado (login + dashboard)
│   └── api/
│       ├── upload/                  session · complete · proxy
│       └── admin/                   login · logout · status · qr · drive/*
├── src/components/                  UploadFlow, CouplePhoto, ShareButton, Ornament
├── src/lib/
│   ├── google/                      oauth.ts · drive.ts
│   ├── config, store, crypto, session, validate, ratelimit, uploader, log
│   └── test-image.ts                PNG generado para «Probar subida»
├── scripts/                         e2e.mjs · dev-with-mock.mjs · mock-google.mjs
└── public/images/                   Foto de los novios
```

Datos que se guardan (nunca fotos): conexión con Drive, carpeta elegida y
contadores de subidas, en `DATA_DIR/state.json` o en Redis. Las fotos viven solo
en Google Drive.
