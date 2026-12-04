-- Usuario de prueba de cada proyecto (el que se usa para entrar a la app que se prueba, NO el del panel), para no
-- tener que escribirlo cada vez. La contraseña se guarda CIFRADA (AES-256-GCM, ver lib/cifrado.js) y la API nunca
-- la devuelve: el servidor la usa directamente cuando el formulario deja la contraseña vacía.

ALTER TABLE proyectos
  ADD COLUMN login_usuario VARCHAR(150) NULL
    COMMENT 'usuario de prueba de la app (para loguearse en flujos, análisis y generador IA)'
    AFTER selectores_login,
  ADD COLUMN login_password_cifrada TEXT NULL
    COMMENT 'contraseña de login_usuario cifrada con lib/cifrado.js (iv:tag:datos en base64). Nunca sale por la API'
    AFTER login_usuario;
