# Feature: mínimo viable publicable y experiencia para todo público

Estado: verificada localmente (29 pruebas automáticas y recorrido completo en navegador con Supabase simulado). Pendiente de desplegar y de probar con una cuenta real.

Objetivo y resultado observable: que cualquier persona, también mayor o poco técnica, pueda crear su cuenta, registrar a su mascota, guardar recuerdos con foto, llevar sus vacunas y borrar lo que quiera, incluida su cuenta; y que la web quede lista para empaquetarse como app híbrida.

Fuentes: solicitud del usuario del 18 de diciembre de 2026; auditorías de backend, frontend y producto de esa misma fecha; `docs/UX_AUDIT_PAWCO.md`; requisitos de App Store y Google Play sobre borrado de cuenta y política de privacidad.

## Qué cambia para el usuario

| Antes | Ahora |
| --- | --- |
| La tipografía y la instalación fallaban (404 de fuentes y manifest) | El servidor sirve fuentes, manifest e iconos PNG; el service worker se instala |
| Un fallo de red mostraba instrucciones de instalación | Pantalla «Sin conexión» con botón Reintentar |
| No se podía borrar la cuenta, una mascota ni un recuerdo | Se puede eliminar todo desde la app, con confirmación clara |
| Los recuerdos no se podían editar; la foto era un segundo paso oculto | Editar y eliminar recuerdos; la foto va en el mismo formulario |
| Fechas como `2026-12-30` y peso `28.5 kg` | «30 de diciembre de 2026» y «28,5 kg» |
| Textos de 10–12 px y grises de bajo contraste | Lectura a 17 px, mínimo 13 px, contraste AA, botones de 48 px o más |
| El botón Atrás del móvil sacaba de la app | Atrás vuelve a la pantalla anterior y cierra los avisos |
| Solo «cerrar sesión en todos mis dispositivos» | Cerrar sesión normal, y la opción global aparte |
| La exportación omitía las vacunas | Incluye mascotas, recuerdos y vacunas |
| Sin páginas legales | `/privacidad`, `/terminos`, `/eliminar-cuenta` y `/ayuda` |
| Fecha de nacimiento obligatoria y exacta | Alternativa «No sé la fecha exacta»: años y meses aproximados |
| Lista de razas de cientos de opciones | Campo con búsqueda al escribir y texto libre |
| Fotos de más de 8 MB o en HEIC se rechazaban | La foto se reduce en el dispositivo antes de subir |

## Decisiones y porqué

- **Los borrados pasan por el servidor** (`DELETE /api/memories`, `/api/pets`, `/api/photos`, `/api/account`). Solo el servidor puede borrar archivos de Storage, así que es el único sitio donde registro y foto se eliminan juntos. No requiere cambiar permisos en la base de datos.
- **La propiedad se comprueba con el cliente del usuario (RLS)** antes de usar la clave de servicio, igual que ya hacía la subida de fotos.
- **Borrar la cuenta pide la contraseña otra vez** y el servidor exige una cabecera de confirmación con el identificador del usuario: dos guardias contra un borrado accidental o forzado.
- **Supabase va empaquetado** en `dist/app.js` en lugar de descargarse de `esm.sh`: la app arranca aunque ese servicio falle y no ejecuta código remoto (requisito habitual de las tiendas). El paquete pasa de 41 KB a unos 320 KB (87 KB comprimido).
- **Navegación con `history.pushState` sin cambiar la URL**: da botón Atrás sin interferir con los enlaces de confirmación de Supabase.
- **Orígenes extra por variable (`EXTRA_ORIGINS`)**: la API solo acepta la app híbrida cuando se configura de forma explícita.
- **Una sola hoja de estilos** sustituye a los tres temas apilados que se pisaban entre sí.

## Riesgos reales

- R-01 Borrado irreversible | pérdida de datos del usuario | contraseña, casilla, diálogo y cabecera de confirmación | pruebas `tests/api.test.mjs`.
- R-02 Fotos huérfanas si falla Storage tras borrar el registro | ocupan espacio, no son accesibles | se registra `PHOTO_CLEANUP_PENDING` en el log de Hostinger.
- R-03 Límite de peticiones en memoria | se reinicia al reiniciar el proceso y no se comparte entre instancias | suficiente para una sola instancia; revisar si se escala.
- R-04 Textos legales | son un borrador redactado a partir de lo que hace la app | deben revisarse antes de publicar en tiendas.

## Pendiente fuera del código

1. Definir `SUPPORT_EMAIL` y `LEGAL_NAME` en Hostinger.
2. Ejecutar `supabase/005_fecha_local.sql` en el editor SQL de Supabase.
3. Probar el recorrido completo con una cuenta real tras desplegar.

## Siguiente fase (no incluida)

App híbrida con Capacitor: `window.PAWCO_CONFIG.apiBase`, `EXTRA_ORIGINS`, inicio de sesión por código de 6 dígitos, cámara nativa, notificaciones locales de vacunas y almacenamiento nativo de la sesión. El código ya tiene los puntos de enganche (`apiBase`, `authStorage`, `api.verify`).

Trazabilidad: servidor `server.mjs`, `lib/config.mjs` | cliente `src/app.js`, `src/backend.js`, `src/domain.js`, `src/style.css` | páginas `src/*.html` | base de datos `supabase/005_fecha_local.sql` | pruebas `tests/api.test.mjs`, `tests/backend.test.mjs`, `tests/database.test.mjs`, `tests/mobile-shell.test.mjs`, `tests/vaccinations.test.mjs`.

Verificación: `npm run check`, `npm run build`, `npm test` (29 correctas).

## Ampliación del 19 de diciembre de 2026

- **Salud ampliada**: tabla `paco_health_records` (migración 006) con desparasitación, visitas al veterinario, medicación, peso y cuidados. Una sola lista con filtros; el aviso de Inicio considera vacunas, desparasitaciones, revisiones y cuidados. El peso del perfil sigue al registro de peso más reciente.
- **Cerca de ti**: `POST /api/places` consulta Google Places desde el servidor (clave privada, sesión obligatoria, 6 búsquedas por minuto por usuario). La ubicación viaja en el cuerpo, no se guarda ni se registra. Sin clave, la app ofrece abrir Google Maps.
- **Razas**: lista propia con búsqueda y botón para abrirla sin teclado.
- **Registro**: avisa si el correo ya tiene cuenta.
- Riesgo R-05 Coste de Google Places | cada búsqueda es facturable por encima del cupo gratuito | campos «Pro», límite por usuario y cuota en Google Cloud | `tests/api.test.mjs`.

## Ampliación del 24 de diciembre de 2026: añadir varias fotos

- **Qué hace**: en Diario, «Añadir varias fotos que ya tengo». El usuario elige hasta 30 fotos; la app marca las que parecen de una mascota y guarda cada una como un recuerdo con la fecha en que se tomó (EXIF; si falta, la del archivo; nunca futura).
- **Detección en el dispositivo**: `src/detector.js` (TensorFlow.js + COCO-SSD) se descarga solo al usarla, unos 5 MB la primera vez. El modelo vive en `src/models/coco-ssd` (ver su `LEEME.md`) y se sirve desde el propio dominio: las fotos no se envían a ningún servidor para analizarlas.
- **Límites conocidos**: reconoce perros y gatos; para «otra mascota» no se analiza y el usuario elige a mano. La especie detectada es orientativa (un perro muy peludo puede salir como gato), por eso la etiqueta dice solo «Mascota». Las fotos anteriores al nacimiento registrado no se pueden guardar.
- **Si algo falla**: sin detector, la carga funciona con selección manual. Si una foto no se sube, su recuerdo se retira y se informa de cuántas fallaron.
- El tope de subidas por usuario pasa de 10 a 40 por minuto para permitir una tanda.
- Pendiente para la app híbrida: revisar la galería con permiso y agrupar por mascota.
