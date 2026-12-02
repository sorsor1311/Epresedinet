const bcrypt = require('bcrypt');
const pool = require('../config/db');
const { generarToken, version } = require('../utils/jwt');
const { fallo, telefonoValido } = require('../utils/errores');


const TABLA = { Cliente: 'clientes', Agente: 'agentes', Propietario: 'propietarios' };

class AuthService {
  /** Registro público: solo crea clientes. Los demás roles los crea el administrador. */
  static async registrarUsuario() {
    throw fallo('El registro publico de cuentas no esta disponible', 403);
  }

  static async login({ correo, password } = {}) {
    if (!correo || !password) throw fallo('El correo y la contraseña son requeridos');
    const [filas] = await pool.execute('SELECT u.id_usuario, u.usuario, u.correo, u.foto_url, u.password, r.nombre AS rol FROM usuarios u INNER JOIN roles r ON r.id_rol = u.fk_rol WHERE u.correo = ?', [String(correo).trim()]);
    const u = filas[0];

    if (!u || !['Administrador', 'Agente'].includes(u.rol) || !(await bcrypt.compare(String(password), u.password))) throw fallo('Credenciales incorrectas', 401);
    if (u.rol === 'Agente') {
      const [[asesor]] = await pool.execute(
        'SELECT activo FROM agentes WHERE fk_usuario = ?',
        [u.id_usuario]
      );

      if (!asesor || Number(asesor.activo) !== 1) {
        throw fallo('Tu cuenta se encuentra desactivada', 403);
      }
    }

    const { password: _h, ...seguro } = u;
    return { usuario: seguro, token: generarToken({...seguro, version:version(u.password,u.correo)}) };
  }

  /** Perfil del usuario autenticado (nombre, teléfono, etc. según su rol). */
  static async perfil(sesion) {
    const [[u]] = await pool.execute('SELECT u.id_usuario, u.usuario, u.correo, u.foto_url, u.fecha_creacion, r.nombre AS rol FROM usuarios u JOIN roles r ON r.id_rol = u.fk_rol WHERE u.id_usuario = ?', [sesion.id_usuario]);
    if (!u) throw fallo('Usuario no encontrado', 404);
    const tabla = TABLA[u.rol];
    let perfil = {};
    if (tabla) { const [[p]] = await pool.query('SELECT * FROM ?? WHERE fk_usuario = ?', [tabla, u.id_usuario]); perfil = p || {}; }
    return { ...u, nombre: perfil.nombre || u.usuario, telefono: perfil.telefono || '', profesion: perfil.profesion || '' };
  }

  static async actualizarPerfil(sesion, { nombre, telefono, profesion } = {}) {
    const tabla = TABLA[sesion.rol];
    if (!tabla) throw fallo('Tu rol no tiene perfil editable');
    if (nombre !== undefined && !String(nombre).trim()) throw fallo('El nombre es obligatorio');
    if (telefono !== undefined && !telefonoValido(telefono)) throw fallo('El teléfono debe contener 10 dígitos');
    const campos = { nombre, telefono, ...(sesion.rol === 'Cliente' ? { profesion } : {}) };
    const sets = Object.entries(campos).filter(([, v]) => v !== undefined);
    if (!sets.length) throw fallo('No hay datos para actualizar');
    await pool.query(`UPDATE ?? SET ${sets.map(() => '?? = ?').join(', ')} WHERE fk_usuario = ?`, [tabla, ...sets.flat(), sesion.id_usuario]);
    return AuthService.perfil(sesion);
  }

  static async cambiarPassword(sesion, { actual, nueva } = {}) {
    if (!require('./seguridadCuenta').claveValida(nueva)) throw fallo('La nueva contraseña debe tener al menos 8 caracteres');
    const [[u]] = await pool.execute('SELECT password FROM usuarios WHERE id_usuario = ?', [sesion.id_usuario]);
    if (!u || !(await bcrypt.compare(String(actual || ''), u.password))) throw fallo('La contraseña actual no es correcta', 401);
    const db=await pool.getConnection();
    try { await db.beginTransaction(); const [r]=await db.execute('UPDATE usuarios SET password = ? WHERE id_usuario = ? AND password = ?', [await bcrypt.hash(nueva, 12), sesion.id_usuario,u.password]); if(!r.affectedRows) throw fallo('La cuenta cambió, vuelve a iniciar sesión',409); await db.execute('DELETE FROM tokens_cuenta WHERE fk_usuario=?',[sesion.id_usuario]); await db.commit(); } catch(e){await db.rollback();throw e;} finally{db.release();}
  }
}
module.exports = AuthService;
