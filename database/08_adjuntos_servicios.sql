CREATE TABLE IF NOT EXISTS servicio_archivos (
 id_archivo BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 fk_solicitud INT UNSIGNED NOT NULL,
 categoria ENUM('fotografia','documento') NOT NULL,
 public_id VARCHAR(255) NOT NULL UNIQUE,
 resource_type VARCHAR(20) NOT NULL,
 formato VARCHAR(15) NOT NULL,
 nombre_original VARCHAR(255) NOT NULL,
 bytes INT UNSIGNED NOT NULL,
 creada_en DATETIME DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (fk_solicitud) REFERENCES solicitudes_servicios(id) ON DELETE RESTRICT,
 INDEX (fk_solicitud)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
