# Publicar Paco dejando huella en Hostinger

Esta aplicación requiere un plan de Hostinger con aplicaciones Node.js: Business Web Hosting o Cloud. En el panel, usa **Websites → Add Website → Deploy Web App** e importa el repositorio de GitHub. Selecciona el tipo **Other**, Node.js 22.x, rama `main`, comando de construcción `npm run build` y comando de inicio `npm start`. Si Hostinger pide un archivo de entrada, usa `hostinger.mjs`.

## Variables de entorno

En el panel de Hostinger, añade estas variables; no subas un archivo `.env` ni copies su contenido al repositorio.

| Variable | Valor de producción |
| --- | --- |
| `PORT` | `3000`. También es el valor predeterminado del servidor en producción. |
| `HOST` | `0.0.0.0` |
| `APP_ORIGIN` | `https://tu-dominio.example` sin `/` final |
| `SUPABASE_URL` | URL HTTPS pública del proyecto Supabase |
| `SUPABASE_PUBLISHABLE_KEY` | Clave publicable `sb_publishable_...` del proyecto |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave privada de servidor; sólo en Hostinger. Necesaria para fotos y para eliminar recuerdos, mascotas y cuentas |
| `SUPPORT_EMAIL` | Correo de soporte que verán los usuarios en Perfil y en las páginas legales |
| `LEGAL_NAME` | Nombre del responsable que figura en privacidad y términos |
| `GOOGLE_PLACES_API_KEY` | Opcional. Clave de Google Maps Platform para listar veterinarios y tiendas cercanas dentro de la app. Sin ella se ofrece abrir Google Maps |
| `EXTRA_ORIGINS` | Vacío en la web. Para la app híbrida: `capacitor://localhost,https://localhost` |

Hostinger puede conectar un proyecto Supabase desde su asistente de base de datos e instalar sus variables automáticamente. Confirma que los nombres coincidan con esta tabla y que la clave de servicio quede privada.

## Ajustes de Supabase antes de invitar usuarios

En **Authentication → URL Configuration** configura:

- **Site URL:** `https://tu-dominio.example`
- **Redirect URLs:** `https://tu-dominio.example`
- Conserva `http://127.0.0.1:4174` sólo para desarrollo local.
- En **Supabase > Authentication > URL Configuration**, configura **Site URL** como `https://viajandoconpaco.com` y añade exactamente `https://viajandoconpaco.com` a **Redirect URLs**. Puedes conservar `http://127.0.0.1:4174` sólo para probar localmente. Sin esa lista permitida, Supabase ignora o rechaza el destino de los correos de recuperación.

Usa el dominio exacto de producción. Supabase usa estas direcciones para confirmación de correo y restablecimiento de contraseña.

## Verificación posterior al despliegue

1. Abre `https://tu-dominio.example/api/health`; debe devolver `{"status":"ok"}`.
2. Registra una cuenta de prueba, confirma el correo, inicia sesión y recupera la contraseña.
3. Registra una mascota y carga una imagen JPEG, PNG o WebP.
4. Comprueba con una segunda cuenta que no puede consultar ni sustituir datos o fotos de la primera.
5. Abre `/manifest.webmanifest` y `/fonts/bricolage-grotesque-400.ttf`: deben responder 200.
6. Abre `/privacidad`: debe mostrar tu correo de soporte y el nombre del responsable.
7. Edita y elimina un recuerdo, y con la cuenta de prueba usa Perfil → Eliminar mi cuenta. Después no debe ser posible iniciar sesión con ella.

## Base de datos

Ejecuta una vez `supabase/005_fecha_local.sql` en el editor SQL de Supabase. Corrige el rechazo de fechas «de hoy» en zonas horarias por delante de UTC y no modifica tablas ni datos.

Si falla la primera publicación, revisa los registros del deployment y el estado de **Deployments** en Hostinger. No edites manualmente `public_html`, porque Hostinger lo regenera al desplegar.

Ejecuta también `supabase/006_salud.sql`: crea la tabla de registros de salud (desparasitación, veterinario, medicación, peso y cuidados). Mientras no exista, la app sigue funcionando solo con vacunas.

## Veterinarios y tiendas cercanas (Google Places)

1. En Google Cloud Console crea o elige un proyecto y activa la facturación.
2. Activa **Places API (New)**.
3. En **Credenciales** crea una clave de API y restríngela a esa API. La clave la usa solo el servidor; no la pegues en el código.
4. Añádela en Hostinger como `GOOGLE_PLACES_API_KEY` y reinicia.

Costes y límites: la app pide solo campos del nivel «Pro» de Places (nombre, dirección, posición y enlace a Maps), que tiene un cupo gratuito mensual; revisa la tarifa vigente en la página de precios de Google Maps Platform. El servidor exige sesión iniciada y limita a 6 búsquedas por minuto por usuario. Conviene fijar además una cuota diaria y una alerta de presupuesto en Google Cloud.
