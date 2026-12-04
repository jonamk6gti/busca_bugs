-- Esquema inicial: usuarios del panel, proyectos (aplicaciones a probar), flujos por proyecto,
-- sesiones de login e índice de ejecuciones (el detalle pesado de cada ejecución -JSON + capturas- sigue
-- viviendo en disco, ver lib/almacen.js; esta tabla es para listar/filtrar rápido y armar el tablero).

CREATE TABLE usuarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  usuario VARCHAR(60) NOT NULL,
  nombre VARCHAR(120) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  rol VARCHAR(20) NOT NULL DEFAULT 'editor',
  activo TINYINT(1) NOT NULL DEFAULT 1,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ultimo_login DATETIME NULL,
  UNIQUE KEY uq_usuarios_usuario (usuario)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE sesiones (
  token CHAR(64) PRIMARY KEY,
  usuario_id INT NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expira_en DATETIME NOT NULL,
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE,
  KEY ix_sesiones_expira (expira_en)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE proyectos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(60) NOT NULL,
  nombre VARCHAR(150) NOT NULL,
  url_base VARCHAR(500) NOT NULL,
  login_url VARCHAR(500) NULL,
  descripcion TEXT NULL,
  activo TINYINT(1) NOT NULL DEFAULT 1,
  creado_por INT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_proyectos_slug (slug),
  FOREIGN KEY (creado_por) REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE flujos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  proyecto_id INT NOT NULL,
  slug VARCHAR(80) NOT NULL,
  nombre VARCHAR(200) NOT NULL,
  descripcion TEXT NULL,
  pasos JSON NOT NULL,
  modifica_datos TINYINT(1) NOT NULL DEFAULT 1,
  falla_esperada TINYINT(1) NOT NULL DEFAULT 0,
  autenticacion VARCHAR(20) NULL COMMENT '"propia" = el flujo gestiona su propio login, no se loguea antes',
  hallazgo TEXT NULL COMMENT 'nota visible en el tablero sobre lo que esta prueba encontró en la app',
  activo TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'borrado lógico: no se listan ni ejecutan los inactivos',
  creado_por INT NULL,
  actualizado_por INT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_flujos_proyecto_slug (proyecto_id, slug),
  FOREIGN KEY (proyecto_id) REFERENCES proyectos(id) ON DELETE CASCADE,
  FOREIGN KEY (creado_por) REFERENCES usuarios(id) ON DELETE SET NULL,
  FOREIGN KEY (actualizado_por) REFERENCES usuarios(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE ejecuciones (
  id INT AUTO_INCREMENT PRIMARY KEY,
  proyecto_id INT NULL,
  flujo_id INT NULL,
  usuario_id INT NULL,
  tipo VARCHAR(20) NOT NULL COMMENT 'simple | profundo | flujo | auditoria',
  url_solicitada VARCHAR(500) NULL,
  titulo VARCHAR(300) NULL,
  ok TINYINT(1) NOT NULL DEFAULT 0,
  completo TINYINT(1) NULL,
  pasos_ok INT NULL,
  pasos_total INT NULL,
  hallazgos_total INT NULL,
  hallazgos_altos INT NULL,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (proyecto_id) REFERENCES proyectos(id) ON DELETE SET NULL,
  FOREIGN KEY (flujo_id) REFERENCES flujos(id) ON DELETE SET NULL,
  FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE SET NULL,
  KEY ix_ejecuciones_proyecto (proyecto_id, creado_en),
  KEY ix_ejecuciones_flujo (flujo_id, creado_en)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
