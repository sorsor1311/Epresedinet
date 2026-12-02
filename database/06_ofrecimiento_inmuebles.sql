CREATE TABLE IF NOT EXISTS ofertas_inmuebles (
    id_oferta INT UNSIGNED NOT NULL AUTO_INCREMENT,
    fk_solicitud INT UNSIGNED NOT NULL,
    modalidad ENUM('venta','arriendo','administracion') NOT NULL,
    fk_tipo_propiedad INT NOT NULL,
    area_m2 DECIMAL(10,2) NULL,
    habitaciones INT UNSIGNED NULL,
    banos INT UNSIGNED NULL,
    parqueaderos INT UNSIGNED NULL,
    precio_esperado DECIMAL(14,2) NULL,
    decision ENUM('pendiente','aprobada','rechazada')
        NOT NULL DEFAULT 'pendiente',
    motivo_decision VARCHAR(2000) NULL,
    fk_usuario_decision INT NULL,
    fecha_decision DATETIME NULL,
    fk_propietario INT NULL,
    fk_propiedad INT NULL,
    creada_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    actualizada_en DATETIME NULL ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id_oferta),
    UNIQUE KEY uq_oferta_solicitud (fk_solicitud),
    UNIQUE KEY uq_oferta_propiedad (fk_propiedad),
    KEY idx_oferta_decision (decision, creada_en),

    FOREIGN KEY (fk_solicitud)
        REFERENCES solicitudes_servicios(id)
        ON DELETE RESTRICT,

    FOREIGN KEY (fk_tipo_propiedad)
        REFERENCES tipo_propiedades(id_tipo_propiedad)
        ON DELETE RESTRICT,

    FOREIGN KEY (fk_usuario_decision)
        REFERENCES usuarios(id_usuario)
        ON DELETE SET NULL,

    FOREIGN KEY (fk_propietario)
        REFERENCES propietarios(id_propietario)
        ON DELETE RESTRICT,

    FOREIGN KEY (fk_propiedad)
        REFERENCES propiedades(id_propiedad)
        ON DELETE RESTRICT,

    CHECK (area_m2 IS NULL OR area_m2 > 0),
    CHECK (precio_esperado IS NULL OR precio_esperado >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS oferta_archivos (
    id_archivo BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    fk_oferta INT UNSIGNED NOT NULL,
    categoria ENUM('fotografia','documento') NOT NULL,
    public_id VARCHAR(255) NOT NULL,
    resource_type VARCHAR(20) NOT NULL,
    formato VARCHAR(15) NOT NULL,
    nombre_original VARCHAR(255) NOT NULL,
    bytes INT UNSIGNED NOT NULL,
    creada_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id_archivo),
    UNIQUE KEY uq_oferta_archivo_public_id (public_id),
    KEY idx_oferta_archivos (fk_oferta, categoria),

    FOREIGN KEY (fk_oferta)
        REFERENCES ofertas_inmuebles(id_oferta)
        ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;