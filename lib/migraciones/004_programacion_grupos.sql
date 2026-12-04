-- Ejecución programada con avisos (por proyecto), grupos de flujos (por pantalla: "Clientes", "Expedientes"…) y
-- flujos de limpieza (borran los datos QA_ que dejan las pruebas; no se marcan por defecto en "ejecutar varios").

ALTER TABLE proyectos
  ADD COLUMN programacion_activa TINYINT(1) NOT NULL DEFAULT 0
    COMMENT '1 = ejecutar los flujos del proyecto todos los días a programacion_hora (ver lib/programador.js)',
  ADD COLUMN programacion_hora CHAR(5) NULL COMMENT 'HH:MM en la zona horaria ZONA_HORARIA (Europe/Madrid por defecto)',
  ADD COLUMN programacion_solo_lectura TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = la ejecución programada salta los flujos que modifican datos',
  ADD COLUMN programacion_limpiar TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = al terminar, ejecutar los flujos de limpieza',
  ADD COLUMN programacion_ultima DATE NULL COMMENT 'último día en que corrió la programación (evita correrla dos veces)',
  ADD COLUMN aviso_webhook VARCHAR(500) NULL COMMENT 'URL de un webhook entrante (Teams, Slack, Google Chat…) para avisar de fallos nuevos';

ALTER TABLE flujos
  ADD COLUMN grupo VARCHAR(80) NULL COMMENT 'pantalla o área a la que pertenece ("Clientes"): agrupa el tablero y "ejecutar varios"' AFTER nombre,
  ADD COLUMN limpieza TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = borra datos de prueba (QA_…): no se marca por defecto y corre al final' AFTER falla_esperada;
