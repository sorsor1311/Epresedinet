CREATE TABLE IF NOT EXISTS tokens_cuenta (
  fk_usuario INT NOT NULL,
  finalidad ENUM('correo','password') NOT NULL,
  hash_token CHAR(64) NOT NULL UNIQUE,
  correo_nuevo VARCHAR(150) NULL,
  expira DATETIME NOT NULL,
  PRIMARY KEY (fk_usuario, finalidad),
  FOREIGN KEY (fk_usuario) REFERENCES usuarios(id_usuario) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
