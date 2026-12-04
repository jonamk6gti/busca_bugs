-- Config por proyecto que antes eran constantes globales de ALCWARE hardcodeadas en lib/motor.js: el iframe de
-- contenido ("cascarón") de apps tipo ALCWARE, y un override de selectores de login para pantallas que no usan
-- ninguno de los patrones genéricos (#user/#username, #password, button.btn-submit...). Ambas NULL = comportamiento
-- genérico de siempre (sin iframe; selectores por defecto), que es lo correcto para la mayoría de las apps.

ALTER TABLE proyectos
  ADD COLUMN iframe_contenido VARCHAR(120) NULL
    COMMENT 'nombre de un iframe cuyo contenido reemplaza a la página para TODOS los pasos, si existe en la pantalla (ver motor.js objetivoPorDefecto). NULL = sin iframe (la mayoría de las apps)'
    AFTER login_url,
  ADD COLUMN selectores_login JSON NULL
    COMMENT 'override de motor.js USER_SELECTORS/PASS_SELECTORS/SUBMIT_SELECTORS para este proyecto: {"usuario":[...],"password":[...],"submit":[...]}. NULL = usar los genéricos'
    AFTER iframe_contenido;
