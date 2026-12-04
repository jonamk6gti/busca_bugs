-- Varios usuarios de prueba por proyecto (los que se usan para entrar a la app que se prueba, NO los del panel).
-- Cada uno guarda su contraseña CIFRADA (AES-256-GCM, ver lib/cifrado.js) y la API nunca la devuelve.
-- El usuario marcado con por_defecto = 1 es el que se usa cuando una ejecución no elige ninguno.

CREATE TABLE proyecto_usuarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  proyecto_id INT NOT NULL,
  etiqueta VARCHAR(80) NOT NULL COMMENT 'nombre que se ve en el panel (p. ej. "Administrador", "Cliente de prueba")',
  usuario VARCHAR(150) NOT NULL,
  password_cifrada TEXT NULL COMMENT 'contraseña cifrada con lib/cifrado.js (iv:tag:datos en base64). Nunca sale por la API',
  por_defecto TINYINT(1) NOT NULL DEFAULT 0,
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_proyecto_usuario (proyecto_id, usuario),
  CONSTRAINT fk_proyecto_usuarios_proyecto FOREIGN KEY (proyecto_id) REFERENCES proyectos(id)
);

-- los usuarios que ya estaban guardados en proyectos.login_usuario pasan a ser el predeterminado de cada proyecto.
-- Las columnas login_usuario / login_password_cifrada quedan sin usar (no se borran por seguridad).
INSERT INTO proyecto_usuarios (proyecto_id, etiqueta, usuario, password_cifrada, por_defecto)
  SELECT id, login_usuario, login_usuario, login_password_cifrada, 1 FROM proyectos WHERE login_usuario IS NOT NULL;
