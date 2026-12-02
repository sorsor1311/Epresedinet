const pool = require('../config/db');
const env = require('../config/env');
const bcrypt = require('bcrypt');
const { randomBytes, createHash } = require('crypto');
const { fallo } = require('../utils/errores');
const hash = t => createHash('sha256').update(t).digest('hex');
const correoValido = c => typeof c === 'string' && c.length <= 150 && /^\S+@\S+\.\S+$/.test(c);
const claveValida = c => typeof c === 'string' && c.length >= 8 && Buffer.byteLength(c) <= 72;
const consulta = `SELECT u.id_usuario,u.correo,u.password,r.nombre AS rol,a.activo FROM usuarios u JOIN roles r ON r.id_rol=u.fk_rol LEFT JOIN agentes a ON a.fk_usuario=u.id_usuario`;
const activo = u => u && (u.rol === 'Administrador' || (u.rol === 'Agente' && Number(u.activo) === 1));
async function enviar(destino, finalidad, token) {
  if (!env.resend.apiKey || !env.resend.from || /\.test$/i.test(destino)) return false;
  const base = new URL(process.env.FRONTEND_PUBLIC_URL || 'http://localhost:5173');
  if (!['https:', 'http:'].includes(base.protocol) || (env.produccion && (!process.env.FRONTEND_PUBLIC_URL || base.protocol !== 'https:'))) throw fallo('Configura la dirección pública del sitio',503);
  base.hash = `/acceso/${finalidad}/${token}`;
  const r = await fetch('https://api.resend.com/emails', {method:'POST', headers:{Authorization:`Bearer ${env.resend.apiKey}`,'Content-Type':'application/json'},body:JSON.stringify({from:env.resend.from,to:[destino],subject:finalidad==='correo'?'Confirma tu nuevo correo - EPRESEDI':'Recupera tu contraseña - EPRESEDI',text:`Abre este enlace de un solo uso, válido por 30 minutos:\n${base.href}\nSi no lo solicitaste, ignora este mensaje.`}),signal:AbortSignal.timeout(7000)});
  return r.ok;
}
async function emitir(u, finalidad, destino) {
  const token = randomBytes(32).toString('hex');
  const h = hash(token);
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();
    const [[actual]]=await db.execute(consulta+' WHERE u.id_usuario=? FOR UPDATE',[u.id_usuario]);
    if(!activo(actual)||actual.password!==u.password||actual.correo!==u.correo){await db.rollback();return false;}
    await db.execute(`INSERT INTO tokens_cuenta(fk_usuario,finalidad,hash_token,correo_nuevo,expira) VALUES(?,?,?,?,UTC_TIMESTAMP()+INTERVAL 30 MINUTE) ON DUPLICATE KEY UPDATE hash_token=VALUES(hash_token),correo_nuevo=VALUES(correo_nuevo),expira=VALUES(expira)`,[u.id_usuario,finalidad,h,finalidad==='correo'?destino:null]);
    await db.commit();
  } catch(e){await db.rollback();throw e;} finally{db.release();}
  let ok=false;
  try { ok=await enviar(destino,finalidad,token); } catch { /* no registrar enlaces privados */ }
  if (!ok) await pool.execute('DELETE FROM tokens_cuenta WHERE hash_token=?',[h]);
  return ok;
}
async function solicitarCorreo(sesion, {correo,actual}={}) {
  correo=typeof correo==='string'?correo.trim().toLowerCase():'';
  if (!correoValido(correo)) throw fallo('Correo inválido');
  const [[u]]=await pool.execute(consulta+' WHERE u.id_usuario=?',[sesion.id_usuario]);
  if (!activo(u) || typeof actual!=='string' || !(await bcrypt.compare(actual,u.password))) throw fallo('Contraseña actual incorrecta');
  if (correo===u.correo.toLowerCase()) throw fallo('El correo ya está registrado en tu cuenta');
  const [[existe]]=await pool.execute('SELECT id_usuario FROM usuarios WHERE correo=?',[correo]);
  if(existe) throw fallo('Correo no disponible',409);
  if (!(await emitir(u,'correo',correo))) throw fallo('No fue posible enviar la verificación',503);
}
async function recuperar({correo}={}) {
  correo=typeof correo==='string'?correo.trim().toLowerCase():'';
  if (!correoValido(correo)) return;
  const [[u]]=await pool.execute(consulta+' WHERE u.correo=?',[correo]);
  if(activo(u)) await emitir(u,'password',u.correo);
}
async function confirmar(finalidad,{token,nueva}={}) {
  if(typeof token!=='string'|| !/^[a-f0-9]{64}$/.test(token)) throw fallo('Enlace inválido o vencido');
  if(finalidad==='password'&&!claveValida(nueva)) throw fallo('Usa entre 8 caracteres y 72 bytes');
  const h=hash(token);
  const [[ref]]=await pool.execute('SELECT fk_usuario FROM tokens_cuenta WHERE hash_token=? AND finalidad=?',[h,finalidad]);
  if(!ref) throw fallo('Enlace inválido o vencido');
  const db=await pool.getConnection();
  try {
    await db.beginTransaction();
    const [[u]]=await db.execute(consulta+' WHERE u.id_usuario=? FOR UPDATE',[ref.fk_usuario]);
    const [[t]]=await db.execute('SELECT * FROM tokens_cuenta WHERE hash_token=? AND finalidad=? AND expira>UTC_TIMESTAMP() FOR UPDATE',[h,finalidad]);
    if(!activo(u)||!t) throw fallo('Enlace inválido o vencido');
    if(finalidad==='correo') {
      await db.execute('UPDATE usuarios SET correo=? WHERE id_usuario=?',[t.correo_nuevo,u.id_usuario]);
      if(u.rol==='Agente') await db.execute('UPDATE agentes SET correo=? WHERE fk_usuario=?',[t.correo_nuevo,u.id_usuario]);
    } else await db.execute('UPDATE usuarios SET password=? WHERE id_usuario=?',[await bcrypt.hash(nueva,12),u.id_usuario]);
    await db.execute('DELETE FROM tokens_cuenta WHERE fk_usuario=?',[u.id_usuario]);
    await db.commit();
  } catch(e) { await db.rollback(); throw e; } finally {db.release();}
}
module.exports={solicitarCorreo,recuperar,confirmar,claveValida};
