const { verificar, version } = require('../utils/jwt');
const pool = require('../config/db');

/** Exige un JWT válido (sin sesiones en memoria: cualquier instancia del backend reconoce al usuario). */
async function usuarioVigente(usuario) {
  if (!usuario || !['Administrador', 'Agente'].includes(usuario.rol)) {
    return false;
  }

  const [[fila]] = await pool.execute(
    `SELECT u.id_usuario, u.password, u.correo, r.nombre AS rol, a.activo
     FROM usuarios u
     JOIN roles r ON r.id_rol = u.fk_rol
     LEFT JOIN agentes a ON a.fk_usuario = u.id_usuario
     WHERE u.id_usuario = ?`,
    [usuario.id_usuario]
  );

  return Boolean(
    fila &&
    fila.rol === usuario.rol &&
    usuario.version === version(fila.password,fila.correo) &&
    (fila.rol === 'Administrador' || Number(fila.activo) === 1)
  );
}

const verificarToken = async (req, res, next) => {
  const cabecera = req.headers.authorization || '';

  if (!cabecera.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Falta el token de acceso'
    });
  }

  let usuario;

  try {
    usuario = verificar(cabecera.slice(7));
  } catch {
    return res.status(401).json({
      success: false,
      message: 'Token invalido o expirado'
    });
  }

  try {
    if (!(await usuarioVigente(usuario))) {
      return res.status(401).json({
        success: false,
        message: 'Tu cuenta no tiene acceso activo al sistema'
      });
    }

    req.usuario = usuario;
    next();

  } catch (e) {
    next(e);
  }
};

const autorizarRoles = (...permitidos) => (req, res, next) => {
  if (!req.usuario || !permitidos.includes(req.usuario.rol)) {
    return res.status(403).json({
      success: false,
      message: 'Acceso no autorizado para este rol'
    });
  }

  next();
};

const autenticacionOpcional = async (req, _res, next) => {
  const cabecera = req.headers.authorization || '';

  if (!cabecera.startsWith('Bearer ')) {
    return next();
  }

  let usuario;

  try {
    usuario = verificar(cabecera.slice(7));
  } catch {
    return next();
  }

  try {
    if (await usuarioVigente(usuario)) {
      req.usuario = usuario;
    }

    next();

  } catch (e) {
    next(e);
  }
};

const limitar = (maximo, ventanaMs = 60_000) => {
  const registro = new Map();
  return (req, res, next) => {
    const ahora = Date.now(), entrada = registro.get(req.ip);
    if (!entrada || ahora > entrada.reinicio) { registro.set(req.ip, { cuenta: 1, reinicio: ahora + ventanaMs }); return next(); }
    if (++entrada.cuenta > maximo) return res.status(429).json({ success: false, message: 'Demasiadas solicitudes. Intenta de nuevo en un minuto.' });
    next();
  };
};

const gestion = [verificarToken, autorizarRoles('Administrador', 'Agente')];
const soloAdmin = [verificarToken, autorizarRoles('Administrador')];
module.exports = { verificarToken, autorizarRoles, autenticacionOpcional, limitar, gestion, soloAdmin };
