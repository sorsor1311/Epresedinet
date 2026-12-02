import { performance } from 'node:perf_hooks';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
if (process.env.ENV_FILE !== '.env.pruebas' || process.env.CONFIRMAR_CARGA !== 'SI') throw Error('Usa exclusivamente .env.pruebas y CONFIRMAR_CARGA=SI');
const env = require('../src/config/env');
if (env.db.host !== '66.33.22.254' || env.db.port !== 43067 || env.db.database !== 'railway') throw Error('Servidor de pruebas no reconocido');
const pool = require('../src/config/db');
const db = await pool.getConnection();
const prefijo = `CARGA-${Date.now()}-`;
try {
  await db.beginTransaction();
  const [[tipo]] = await db.query('SELECT id_tipo_propiedad FROM tipo_propiedades ORDER BY id_tipo_propiedad LIMIT 1');
  if (!tipo) throw Error('No hay tipos de propiedad');
  const [dueño] = await db.execute('INSERT INTO propietarios (nombre,correo,telefono) VALUES (?,?,?)',[prefijo,`${prefijo}@epresedi.test`,'3000000000']);
  let cantidad = 0;
  for (const meta of [100,1000,5000,10000]) {
    const inicio = performance.now();
    while(cantidad < meta) {
      const lote = Array.from({length:Math.min(100,meta-cantidad)},(_,i)=>[prefijo+(cantidad+i),dueño.insertId,tipo.id_tipo_propiedad,'disponible',150000000,'Zona sintética']);
      await db.query('INSERT INTO propiedades (direccion,fk_propietario,fk_tipo_propiedad,estado,precio_venta,zona) VALUES ?', [lote]);
      cantidad += lote.length;
    }
    const insercion = performance.now()-inicio;
    const tiempos=[];
    for(let i=0;i<30;i++) {
      const t=performance.now();
      await db.execute("SELECT id_propiedad,direccion,precio_venta FROM propiedades WHERE estado='disponible' AND precio_venta BETWEEN ? AND ? AND direccion LIKE ? ORDER BY id_propiedad DESC LIMIT 100",[100000000,200000000,prefijo+'%']);
      tiempos.push(performance.now()-t);
    }
    tiempos.sort((a,b)=>a-b);
    console.log(JSON.stringify({registros:meta,insercionIncrementalMs:insercion,consultas:30,minMs:tiempos[0],maxMs:tiempos.at(-1),promedioMs:tiempos.reduce((a,b)=>a+b,0)/tiempos.length,p95Ms:tiempos[Math.ceil(tiempos.length*.95)-1]}));
  }
} finally { await db.rollback(); db.release(); await pool.end(); }
