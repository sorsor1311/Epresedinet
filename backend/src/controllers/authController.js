const AuthService = require('../services/authService');
const { ejecutar } = require('../utils/errores');

exports.registrar = ejecutar(async (req, res) => res.status(201).json({ success: true, message: 'Usuario registrado correctamente', data: await AuthService.registrarUsuario(req.body) }));
exports.login = ejecutar(async (req, res) => res.json({ success: true, message: 'Inicio de sesión exitoso', data: await AuthService.login(req.body) }));
exports.perfil = ejecutar(async (req, res) => res.json({ success: true, data: await AuthService.perfil(req.usuario) }));
exports.actualizarPerfil = ejecutar(async (req, res) => res.json({ success: true, data: await AuthService.actualizarPerfil(req.usuario, req.body) }));
exports.cambiarPassword = ejecutar(async (req, res) => { await AuthService.cambiarPassword(req.usuario, req.body); res.json({ success: true, message: 'Contraseña actualizada' }); });

const FotoPerfil = require('../services/fotoPerfilService');

exports.cambiarFoto = [
  (req, res, next) => FotoPerfil.recibir(req, res, error => {
    if (error) return res.status(400).json({
      success: false,
      message: 'Selecciona una sola imagen de maximo 5 MB'
    });
    next();
  }),
  ejecutar(async (req, res) => {
    const data = await FotoPerfil.cambiar(req.usuario.id_usuario, req.file);
    res.json({ success: true, data });
  })
];

exports.eliminarFoto = ejecutar(async (req, res) => {
  const data = await FotoPerfil.eliminar(req.usuario.id_usuario);
  res.json({ success: true, data });
});
const Seguridad = require('../services/seguridadCuenta');
exports.solicitarCorreo = ejecutar(async(req,res)=>{await Seguridad.solicitarCorreo(req.usuario,req.body);res.json({success:true});});
exports.recuperar = ejecutar(async(req,res)=>{await Seguridad.recuperar(req.body);res.json({success:true,message:'Si la cuenta está habilitada, recibirás instrucciones por correo.'});});
exports.confirmarCorreo = ejecutar(async(req,res)=>{await Seguridad.confirmar('correo',req.body);res.json({success:true});});
exports.restablecer = ejecutar(async(req,res)=>{await Seguridad.confirmar('password',req.body);res.json({success:true});});
