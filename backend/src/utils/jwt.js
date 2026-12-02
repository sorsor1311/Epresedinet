const jwt = require('jsonwebtoken');
const env = require('../config/env');
const { createHmac } = require('crypto');
const version = (password, correo) => createHmac('sha256', env.jwtSecret).update(password+'\0'+correo).digest('hex');
const generarToken = usuario => jwt.sign({ id_usuario: usuario.id_usuario, correo: usuario.correo, rol: usuario.rol, version: usuario.version }, env.jwtSecret, { expiresIn: env.jwtExpira });
const verificar = token => jwt.verify(token, env.jwtSecret);
module.exports = { generarToken, verificar, version };
