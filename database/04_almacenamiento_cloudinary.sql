DROP PROCEDURE IF EXISTS ep_cloudinary_columna;

DELIMITER $$

CREATE PROCEDURE ep_cloudinary_columna(
    IN tabla VARCHAR(64),
    IN columna VARCHAR(64),
    IN definicion VARCHAR(255)
)
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = tabla
          AND COLUMN_NAME = columna
    ) THEN
        SET @sentencia = CONCAT(
            'ALTER TABLE `', tabla,
            '` ADD COLUMN `', columna,
            '` ', definicion
        );

        PREPARE consulta FROM @sentencia;
        EXECUTE consulta;
        DEALLOCATE PREPARE consulta;
    END IF;
END$$

DELIMITER ;

CALL ep_cloudinary_columna(
    'propiedad_fotos', 'public_id', 'VARCHAR(255) NULL'
);

CALL ep_cloudinary_columna(
    'usuarios', 'foto_url', 'VARCHAR(500) NULL'
);

CALL ep_cloudinary_columna(
    'usuarios', 'foto_public_id', 'VARCHAR(255) NULL'
);

DROP PROCEDURE IF EXISTS ep_cloudinary_columna;