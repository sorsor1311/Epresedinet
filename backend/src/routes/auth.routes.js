const router = require('express').Router();
const c = require('../controllers/authController');
const { verificarToken, limitar } = require('../middlewares/authMiddleware');
const env = require('../config/env');

router.post('/login', limitar(env.limiteAuth), c.login);
router.get('/me', verificarToken, c.perfil);
router.put('/me', verificarToken, c.actualizarPerfil);
router.put('/password', verificarToken, limitar(env.limiteAuth), c.cambiarPassword);
router.post('/foto', verificarToken, limitar(env.limiteAuth), c.cambiarFoto);
router.delete('/foto', verificarToken, limitar(env.limiteAuth), c.eliminarFoto);
router.put('/email', verificarToken, limitar(5), c.solicitarCorreo);
router.post('/email/confirmar', limitar(10), c.confirmarCorreo);
router.post('/recuperar', limitar(5), c.recuperar);
router.post('/restablecer', limitar(10), c.restablecer);
module.exports = router;
