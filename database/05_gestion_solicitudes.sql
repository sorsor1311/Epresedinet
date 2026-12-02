DROP PROCEDURE IF EXISTS ep_servicio_columna;

DELIMITER $$

CREATE PROCEDURE ep_servicio_columna(
    IN columna VARCHAR(64),
    IN definicion VARCHAR(500)
)
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'solicitudes_servicios'
          AND COLUMN_NAME = columna
    ) THEN
        SET @sentencia = CONCAT(
            'ALTER TABLE solicitudes_servicios ADD COLUMN `',
            columna, '` ', definicion
        );

        PREPARE consulta FROM @sentencia;
        EXECUTE consulta;
        DEALLOCATE PREPARE consulta;
    END IF;
END$$

DELIMITER ;

CALL ep_servicio_columna(
    'fk_agente',
    'INT NULL'
);
CALL ep_servicio_columna(
    'tipo_documento',
    'VARCHAR(30) NULL'
);
CALL ep_servicio_columna(
    'numero_documento',
    'VARCHAR(30) NULL'
);
CALL ep_servicio_columna(
    'municipio',
    'VARCHAR(100) NULL'
);
CALL ep_servicio_columna(
    'barrio',
    'VARCHAR(100) NULL'
);
CALL ep_servicio_columna(
    'direccion',
    'VARCHAR(250) NULL'
);
CALL ep_servicio_columna(
    'tipo_inmueble',
    'VARCHAR(50) NULL'
);
CALL ep_servicio_columna(
    'consentimiento',
    'TINYINT(1) NULL DEFAULT NULL'
);
CALL ep_servicio_columna(
    'consentimiento_fecha',
    'DATETIME NULL'
);
CALL ep_servicio_columna(
    'actualizada_en',
    'DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP'
);

DROP PROCEDURE IF EXISTS ep_servicio_columna;

ALTER TABLE solicitudes_servicios
MODIFY COLUMN estado ENUM(
    'pendiente',
    'en atención',
    'cerrada',
    'en revisión',
    'pendiente de visita',
    'visita confirmada',
    'en cotización',
    'en ejecución',
    'finalizada',
    'rechazada',
    'cancelada'
) NOT NULL DEFAULT 'pendiente';

CREATE TABLE IF NOT EXISTS historial_servicios (
    id_historial BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    fk_solicitud INT UNSIGNED NOT NULL,
    fk_usuario INT NULL,
    estado_anterior VARCHAR(40) NULL,
    estado_nuevo VARCHAR(40) NULL,
    observacion VARCHAR(2000) NULL,
    creada_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_historial_solicitud (fk_solicitud, creada_en),
    FOREIGN KEY (fk_solicitud)
        REFERENCES solicitudes_servicios(id)
        ON DELETE RESTRICT,
    FOREIGN KEY (fk_usuario)
        REFERENCES usuarios(id_usuario)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

DROP PROCEDURE IF EXISTS ep_servicio_relacion;

DELIMITER $$

CREATE PROCEDURE ep_servicio_relacion()
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM INFORMATION_SCHEMA.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'solicitudes_servicios'
          AND INDEX_NAME = 'idx_servicio_agente_estado'
    ) THEN
        ALTER TABLE solicitudes_servicios
        ADD INDEX idx_servicio_agente_estado (fk_agente, estado);
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'solicitudes_servicios'
          AND COLUMN_NAME = 'fk_agente'
          AND REFERENCED_TABLE_NAME = 'agentes'
          AND REFERENCED_COLUMN_NAME = 'id_agente'
    ) THEN
        ALTER TABLE solicitudes_servicios
        ADD CONSTRAINT fk_servicio_agente
        FOREIGN KEY (fk_agente)
        REFERENCES agentes(id_agente)
        ON DELETE SET NULL;
    END IF;
END$$

DELIMITER ;

CALL ep_servicio_relacion();

DROP PROCEDURE IF EXISTS ep_servicio_relacion;


CREATE TABLE IF NOT EXISTS visitas_servicios (
    id_visita BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    fk_solicitud INT UNSIGNED NOT NULL,
    fk_agente INT NOT NULL,
    fecha_inicio DATETIME NOT NULL,
    fecha_fin DATETIME NOT NULL,
    estado ENUM(
        'programada',
        'reprogramada',
        'realizada',
        'cancelada'
    ) NOT NULL DEFAULT 'programada',
    observaciones VARCHAR(2000) NULL,
    motivo_cancelacion VARCHAR(500) NULL,
    creada_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizada_en DATETIME NULL
        DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,

    INDEX idx_visita_servicio (fk_solicitud),
    INDEX idx_visita_agente_fecha (
        fk_agente, fecha_inicio, estado
    ),

    CONSTRAINT fk_visita_servicio_solicitud
        FOREIGN KEY (fk_solicitud)
        REFERENCES solicitudes_servicios(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_visita_servicio_agente
        FOREIGN KEY (fk_agente)
        REFERENCES agentes(id_agente)
        ON DELETE RESTRICT,

    CONSTRAINT chk_visita_servicio_fecha
        CHECK (fecha_fin > fecha_inicio)

) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
