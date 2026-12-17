const { Client, GatewayIntentBits } = require('discord.js');
const http = require('http');
const fs = require('fs');

// ================== CONFIGURACIÓN ==================
const PORT = process.env.PORT || 10000;

// Si en Render tienes un Persistent Disk, pon DATA_FILE=/ruta/del/disco/tareas.json
const DATOS_FILE = process.env.DATA_FILE || './tareas.json';
const HORA_AVISO = 20;
const MINUTO_AVISO = 0;

// Sesión de juego: empieza a las HORA_AVISO (20:00) y termina a las HORA_FIN_SESION (12:00) del día siguiente
const HORA_FIN_SESION = 12;

// Robos de 7 días. Cada uno avisa 2 veces:
//  1) a las 20:00 de la sesión en la que se acaba el cooldown
//  2) a la hora exacta en la que se acaba (la misma hora a la que se tiró, 7 días después)
const ROBOS = {
    // ----- Robos -----
    joyeria: 7,
    gun: 7,
    pawnshop: 7,
    maritimo: 7,
    almacen: 7,

    // ----- Quests -----
    ayawaska: 7,
    portaaviones: 7,
    yate: 7,
    moneda: 7,          // Moneda: Sede TheLost
    stab: 7,            // Cajas: Stab City TheLost
    elysian: 7,         // Elysian Field: Caja TheLost
    cypress: 7,         // Cypress Flats: Caja TheLost
    davis: 7,           // Davis Quartz: Caja TheLost
    subteraneo: 7,
    mercachifle: 7,
    mecanico: 7,
    obreros: 7,

    // ----- Furgonetas (funcionan igual que !gun pero salen en !furgos, no en !robos) -----
    tacticos: 7,        // Camión de Accesorio Tácticos
    piezas: 7,          // Furgoneta de Piezas de Armas
    cultivo: 7,         // Furgoneta de Cultivo
    gruppe6: 7,         // Furgón Gruppe6
    electronica: 7,     // Furgoneta de Electrónica
    materiales: 7,      // Camión de Materiales
    farmaceutico: 7,    // Camión Farmacéutico
    municion: 7,        // Furgoneta de Munición
    armeria: 7          // Furgoneta de Armería
};

// Cuáles de los de arriba son furgonetas (salen en !furgos)
const FURGONETAS = ['tacticos', 'piezas', 'cultivo', 'gruppe6', 'electronica', 'materiales', 'farmaceutico', 'municion', 'armeria'];

// Robos con temporizadores de horas exactas
const TEMPORIZADORES = {
    weedrun: 4 * 60 * 60 * 1000,
    bigtoni: 24 * 60 * 60 * 1000
};

// Avisos aparte (no salen en !robos, salvo el aéreo)
const RECORDATORIOS = {
    cosecha: {
        cadaMs: 2 * 60 * 60 * 1000,
        veces: 4,
        everyoneAlFinal: true,
        de: 'de la cosecha',
        inicio: 'Cosecha iniciada. Te aviso cada 2 horas durante 8 horas (4 avisos).'
    },
    duplicado: {
        cadaMs: 3 * 60 * 60 * 1000,
        veces: 1,
        everyoneAlFinal: false,
        de: 'del duplicado',
        inicio: 'Duplicado iniciado. Te aviso en 3 horas.'
    },
    duplicado2h: {
        cadaMs: 2 * 60 * 60 * 1000,
        veces: 1,
        everyoneAlFinal: false,
        de: 'del duplicado de 2h',
        inicio: 'Duplicado de 2h iniciado. Te aviso en 2 horas.'
    },
    // Aéreo: PERSONAL (cada persona el suyo), cada 8 horas, etiqueta a quien lo tiró. Sale en !robos con tu estado
    aereo: {
        cadaMs: 8 * 60 * 60 * 1000,
        veces: 1,
        everyoneAlFinal: false,
        de: 'del aéreo',
        inicio: 'Aéreo iniciado. Te aviso en 8 horas.'
    }
};

// Otros nombres con los que se puede escribir un comando
const ALIAS = {
    cosechado: 'cosecha'
};

// ================== MISIONES ==================
// Son PERSONALES: cada miembro tiene las suyas. Funcionan en todos los servidores.
// El cooldown real es de 22 horas, pero el aviso sale a las 21h 30min y etiqueta a quien la tiró (1 sola vez).
const MISIONES = ['setas', 'casa', 'bici', 'carrera', 'farmacia', 'tumbas', 'rabino'];
const MISION_COOLDOWN_MS = 22 * 60 * 60 * 1000;
const MISION_AVISO_MS = (21 * 60 + 30) * 60 * 1000;

// Las misiones funcionan en todos los servidores
function misionesPermitidas() {
    return true;
}

// Nombres antiguos
const RENOMBRES = {
    robo1: 'gun',
    robo4: 'pawnshop',
    robo5: 'subteraneo'
};

// ================== EVITAR QUE EL BOT SE CAIGA POR ERRORES ==================
process.on('unhandledRejection', (e) => {
    console.error('[unhandledRejection]', e);
});
process.on('uncaughtException', (e) => {
    console.error('[uncaughtException]', e);
});

// ================== FUNCIONES ==================
function quitarAcentos(s) {
    return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function esRobo(nombre) {
    return Object.prototype.hasOwnProperty.call(ROBOS, nombre);
}

function esTemporizador(nombre) {
    return Object.prototype.hasOwnProperty.call(TEMPORIZADORES, nombre);
}

function esRecordatorio(nombre) {
    return Object.prototype.hasOwnProperty.call(RECORDATORIOS, nombre);
}

function nombreReal(nombre) {
    return Object.prototype.hasOwnProperty.call(ALIAS, nombre) ? ALIAS[nombre] : nombre;
}

function ahoraMadrid() {
    return new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Madrid' }));
}

function hoyStr() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });
}

function diasEntre(a, b) {
    const [ya, ma, da] = a.split('-').map(Number);
    const [yb, mb, db] = b.split('-').map(Number);
    return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86400000);
}

function formatearTiempo(ms) {
    const totalMin = Math.max(1, Math.ceil(ms / 60000));
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    return h > 0 ? `${h}h ${m}min` : `${m}min`;
}

function formatearHora(ms) {
    const p = {};
    new Intl.DateTimeFormat('es-ES', {
        timeZone: 'Europe/Madrid',
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    }).formatToParts(new Date(ms)).forEach(x => {
        p[x.type] = x.value;
    });
    return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
}

// ---------- Horas de Madrid (respetan el cambio de hora de verano/invierno) ----------
function partesMadrid(ms) {
    const p = {};
    new Intl.DateTimeFormat('en-US', {
        timeZone: 'Europe/Madrid',
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
    }).formatToParts(new Date(ms)).forEach(x => {
        p[x.type] = x.value;
    });
    return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}

// Diferencia (ms) entre la hora de Madrid y UTC en ese instante
function offsetMadrid(ms) {
    const p = partesMadrid(ms);
    const comoUTC = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
    return comoUTC - Math.floor(ms / 1000) * 1000;
}

// Convierte una fecha y hora del reloj de Madrid a milisegundos
function madridAMs(y, mo, d, h, mi, s = 0) {
    const comoUTC = Date.UTC(y, mo - 1, d, h, mi, s);
    let ms = comoUTC - offsetMadrid(comoUTC);
    ms = comoUTC - offsetMadrid(ms); // corrige si el cambio de hora cae en medio
    return ms;
}

// Suma N días manteniendo la MISMA hora del reloj de Madrid
function sumarDiasMadrid(ms, dias) {
    const p = partesMadrid(ms);
    return madridAMs(p.y, p.mo, p.d + dias, p.h, p.mi, p.s);
}

// Primer aviso: las 20:00 de la sesión en la que cae "proximo"
//  - si cae antes de las 12:00, la sesión empezó a las 20:00 del día anterior
//  - si cae a las 12:00 o más tarde, el aviso es a las 20:00 de ese mismo día
function aviso1De(proximo) {
    const p = partesMadrid(proximo);
    const dia = p.h < HORA_FIN_SESION ? p.d - 1 : p.d;
    return madridAMs(p.y, p.mo, dia, HORA_AVISO, MINUTO_AVISO);
}

// ================== ALMACENAMIENTO PERSISTENTE (UPSTASH REDIS) ==================
// Si defines UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN, los datos se guardan
// en Upstash y sobreviven a los reinicios de Render. Si no, se usa el archivo local.
const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const USA_UPSTASH = Boolean(UPSTASH_URL && UPSTASH_TOKEN);
const CLAVE_REDIS = 'tareas';

let DATOS = { usuarios: {}, robos: {}, misiones: {} };
let colaGuardado = Promise.resolve();

async function upstash(comando) {
    const res = await fetch(UPSTASH_URL, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${UPSTASH_TOKEN}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(comando)
    });
    if (!res.ok) throw new Error(`Upstash respondió ${res.status}`);
    const json = await res.json();
    if (json.error) throw new Error(json.error);
    return json.result;
}

// Estructura: { usuarios: { id: { cosecha, duplicado... } }, robos: { gun: {...}, weedrun: {...} }, misiones: { id: { setas: {...} } } }
// Los robos y temporizadores son COMPARTIDOS por todo el servidor.
// Cosecha, duplicados y misiones son de cada usuario.
function normalizarDatos(d) {
    const usuarios = (d && d.usuarios) || {};
    const robos = (d && d.robos) || {};
    const misiones = (d && d.misiones) || {};

    for (const misRobos of Object.values(usuarios)) {
        for (const [viejo, nuevo] of Object.entries(RENOMBRES)) {
            if (misRobos[viejo]) {
                if (!misRobos[nuevo]) misRobos[nuevo] = misRobos[viejo];
                delete misRobos[viejo];
            }
        }
    }

    // Migración: los robos que estaban guardados por usuario pasan a la lista compartida
    // (si dos personas tenían el mismo robo, se queda el más reciente)
    for (const [userId, misRobos] of Object.entries(usuarios)) {
        for (const nombre of [...Object.keys(ROBOS), ...Object.keys(TEMPORIZADORES)]) {
            const r = misRobos[nombre];
            if (!r) continue;
            delete misRobos[nombre];

            let nuevo;
            if (esRobo(nombre)) {
                let tirado = r.tirado;
                if (!tirado && r.ultima) {
                    const [y, m, dd] = r.ultima.split('-').map(Number);
                    tirado = madridAMs(y, m, dd, 12, 0);
                }
                if (!tirado) tirado = Date.now();

                const proximo = sumarDiasMadrid(tirado, ROBOS[nombre]);
                nuevo = {
                    tirado,
                    proximo,
                    aviso1: aviso1De(proximo),
                    aviso1Enviado: false,
                    exactoEnviado: false,
                    activa: Boolean(r.activa),
                    canal: r.canal,
                    por: userId
                };
            } else {
                nuevo = {
                    tirado: r.proximo ? r.proximo - TEMPORIZADORES[nombre] : 0,
                    proximo: r.proximo,
                    activa: Boolean(r.activa),
                    canal: r.canal,
                    por: userId
                };
            }

            const actual = robos[nombre];
            if (!actual || (nuevo.tirado || 0) > (actual.tirado || 0)) robos[nombre] = nuevo;
        }
    }

    // Si un temporizador antiguo pasa a ser robo de días (ej: mercachifle), se le añaden sus avisos
    for (const nombre of Object.keys(ROBOS)) {
        const r = robos[nombre];
        if (r && r.proximo && r.aviso1 === undefined) {
            r.aviso1 = aviso1De(r.proximo);
            r.aviso1Enviado = Date.now() >= r.aviso1;
            r.exactoEnviado = false;
        }
    }

    return { usuarios, robos, misiones };
}

// Se llama UNA vez al arrancar, antes de conectar el bot
async function cargarInicial() {
    try {
        if (USA_UPSTASH) {
            const raw = await upstash(['GET', CLAVE_REDIS]);
            DATOS = normalizarDatos(raw ? JSON.parse(raw) : {});
            console.log('[datos] Cargados desde Upstash');
        } else {
            DATOS = normalizarDatos(JSON.parse(fs.readFileSync(DATOS_FILE, 'utf8')));
            console.log('[datos] Cargados desde archivo local (ATENCIÓN: se pierden si Render reinicia)');
        }
    } catch (e) {
        if (e.code !== 'ENOENT') {
            console.error('[datos] Error cargando datos:', e.message);
        }
        DATOS = { usuarios: {}, robos: {}, misiones: {} };
    }
}

// Siempre devuelve los datos en memoria (síncrono)
function cargarDatos() {
    return DATOS;
}

// Guarda en memoria al instante y persiste en segundo plano
function guardarDatos(datos) {
    DATOS = datos;
    const copia = JSON.stringify(datos, null, 2);

    colaGuardado = colaGuardado.then(async () => {
        try {
            if (USA_UPSTASH) {
                await upstash(['SET', CLAVE_REDIS, copia]);
            } else {
                fs.writeFileSync(DATOS_FILE, copia);
            }
        } catch (e) {
            console.error('[guardarDatos] NO se pudo guardar:', e.message);
        }
    });

    return true;
}

function esperar(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// ================== SERVIDOR WEB (RENDER) ==================
const server = http.createServer((req, res) => {
    res.writeHead(200);
    res.end('Bot activo');
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor web escuchando en el puerto ${PORT}`);
});

// ================== BOT ==================
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ]
});

client.on('error', (e) => console.error('[client error]', e));

// Enviar mensaje a un canal (con fallback por si no está en caché)
async function enviarACanal(canalId, mensaje) {
    const canal = await client.channels.fetch(canalId);
    if (!canal) throw new Error('Canal no encontrado');
    await canal.send(mensaje);
}

let iniciado = false;

function iniciarBot() {
    if (iniciado) return;
    iniciado = true;

    console.log(`¡CONECTADO CON ÉXITO! Bot logueado como: ${client.user.tag}`);
    console.log(`Archivo de datos: ${DATOS_FILE}`);

    // ============ AVISOS DE ROBOS DE 7 DÍAS ============
    // Aviso 1: a las 20:00 de la sesión (20:00 -> 12:00) en la que se acaba el cooldown
    // Aviso 2: a la hora exacta en la que se acaba (la misma hora a la que se tiró)
    setInterval(async () => {
        try {
            const datos = cargarDatos();
            const ahora = Date.now();
            const pendientes = [];

            for (const nombre of Object.keys(ROBOS)) {
                const r = datos.robos[nombre];
                if (!r || !r.activa || !r.canal || !r.proximo) continue;

                const toca1 = !r.aviso1Enviado && ahora >= r.aviso1;      // 20:00 de la sesión
                const toca2 = !r.exactoEnviado && ahora >= r.proximo;     // hora exacta del cooldown

                if (toca1) r.aviso1Enviado = true;
                if (toca2) r.exactoEnviado = true;

                // Si los dos tocan a la vez (el bot estuvo apagado), solo se manda uno
                if (toca2) {
                    pendientes.push({ nombre, canalId: r.canal, contenido: `Ya puedes hacer el ${nombre} @everyone` });
                } else if (toca1) {
                    pendientes.push({ nombre, canalId: r.canal, contenido: `Hoy tienes que hacer el ${nombre} @everyone` });
                }

                // Cuando han salido los dos avisos, el robo queda libre
                if (r.aviso1Enviado && r.exactoEnviado) r.activa = false;
            }

            if (pendientes.length === 0) return;

            guardarDatos(datos);

            for (const { nombre, canalId, contenido } of pendientes) {
                try {
                    await enviarACanal(canalId, {
                        content: contenido,
                        allowedMentions: { parse: ['everyone'] }
                    });
                    console.log(`[aviso] ${nombre}: ${contenido}`);
                } catch (e) {
                    console.error(`No pude avisar en el canal ${canalId}:`, e.message);
                }

                await esperar(1000);
            }
        } catch (e) {
            console.error('[intervalo robos] Error:', e);
        }
    }, 10000);

    // ============ AVISO DE TEMPORIZADORES ============
    // Mercachifle y Bigtoni: etiqueta a quien lo tiró
    // Weedrun: etiqueta a @everyone
    setInterval(async () => {
        try {
            const datos = cargarDatos();
            const ahora = Date.now();
            const pendientes = [];

            for (const nombre of Object.keys(TEMPORIZADORES)) {
                const r = datos.robos[nombre];

                if (!r || !r.activa || !r.proximo || !r.canal) continue;
                if (ahora < r.proximo) continue;

                r.activa = false;

                pendientes.push({
                    userId: r.por,
                    nombre,
                    canalId: r.canal
                });
            }

            if (pendientes.length === 0) return;

            guardarDatos(datos);

            for (const { userId, nombre, canalId } of pendientes) {
                try {
                    if (nombre === 'weedrun' || !userId) {
                        await enviarACanal(canalId, {
                            content: `Ya puedes hacer el ${nombre} @everyone`,
                            allowedMentions: { parse: ['everyone'] }
                        });
                    } else {
                        await enviarACanal(canalId, {
                            content: `<@${userId}> Ya puedes hacer el ${nombre}`,
                            allowedMentions: { users: [userId] }
                        });
                    }
                    console.log(`[aviso] ${nombre} enviado`);
                } catch (e) {
                    console.error(`No pude avisar del ${nombre} en el canal ${canalId}:`, e.message);
                }

                await esperar(1000);
            }
        } catch (e) {
            console.error('[intervalo temporizadores] Error:', e);
        }
    }, 10000);

    // ============ AVISOS DE MISIONES ============
    // Un solo aviso por misión, a las 21h 30min de haberla tirado, que etiqueta a quien la tiró
    setInterval(async () => {
        try {
            const datos = cargarDatos();
            const ahora = Date.now();
            const pendientes = [];

            for (const [userId, mias] of Object.entries(datos.misiones || {})) {
                for (const nombre of MISIONES) {
                    const m = mias[nombre];

                    if (!m || !m.activa || m.avisado || !m.canal) continue;
                    if (ahora < m.aviso) continue;

                    m.avisado = true;
                    pendientes.push({ userId, nombre, canalId: m.canal, falta: m.proximo - ahora });
                }
            }

            if (pendientes.length === 0) return;

            guardarDatos(datos);

            for (const { userId, nombre, canalId, falta } of pendientes) {
                const texto = falta > 0
                    ? `<@${userId}> Pasadas 21h 30min de ${nombre}: en ${formatearTiempo(falta)} ya puedes volver a hacerlo.`
                    : `<@${userId}> ${nombre}: ya puedes volver a hacerlo.`;

                try {
                    await enviarACanal(canalId, { content: texto, allowedMentions: { users: [userId] } });
                    console.log(`[aviso] mision ${nombre} enviada a ${userId}`);
                } catch (e) {
                    console.error(`No pude avisar de la mision ${nombre} en el canal ${canalId}:`, e.message);
                }

                await esperar(1000);
            }
        } catch (e) {
            console.error('[intervalo misiones] Error:', e);
        }
    }, 10000);

    // ============ AVISOS DE COSECHA Y DUPLICADOS ============
    // Los avisos normales etiquetan al usuario que tiró el comando
    // El último aviso de la cosecha etiqueta a everyone
    setInterval(async () => {
        try {
            const datos = cargarDatos();
            const ahora = Date.now();
            const pendientes = [];

            for (const [userId, misRobos] of Object.entries(datos.usuarios)) {
                for (const [nombre, conf] of Object.entries(RECORDATORIOS)) {
                    const r = misRobos[nombre];

                    if (!r || !r.activa || !r.proximo || !r.canal) continue;
                    if (ahora < r.proximo) continue;

                    r.enviados = (r.enviados || 0) + 1;
                    const esUltimo = r.enviados >= conf.veces;

                    if (esUltimo) {
                        r.activa = false;
                    } else {
                        // Si el bot estuvo apagado, no mandar todos los avisos atrasados de golpe
                        r.proximo = Math.max(r.proximo + conf.cadaMs, ahora + 60000);
                    }

                    pendientes.push({ userId, nombre, canalId: r.canal, n: r.enviados, esUltimo });
                }
            }

            if (pendientes.length === 0) return;

            guardarDatos(datos);

            for (const { userId, nombre, canalId, n, esUltimo } of pendientes) {
                const conf = RECORDATORIOS[nombre];
                const horas = (n * conf.cadaMs) / 3600000;

                let mensaje;
                if (esUltimo && conf.everyoneAlFinal) {
                    mensaje = {
                        content: `@everyone Aviso ${n}/${conf.veces} para ir a cosechar (han pasado ${horas}h)`,
                        allowedMentions: { parse: ['everyone'] }
                    };
                } else if (conf.veces > 1) {
                    mensaje = {
                        content: `<@${userId}> Aviso ${n}/${conf.veces} para ir a cosechar (han pasado ${horas}h)`,
                        allowedMentions: { users: [userId] }
                    };
                } else {
                    mensaje = {
                        content: `<@${userId}> Han pasado ${horas} horas ${conf.de}`,
                        allowedMentions: { users: [userId] }
                    };
                }

                try {
                    await enviarACanal(canalId, mensaje);
                    console.log(`[aviso] ${nombre} enviado a ${userId}`);
                } catch (e) {
                    console.error(`No pude avisar ${conf.de} en el canal ${canalId}:`, e.message);
                }

                await esperar(1000);
            }
        } catch (e) {
            console.error('[intervalo recordatorios] Error:', e);
        }
    }, 10000);
}

// Compatible con discord.js v14 ('ready') y v14.17+/v15 ('clientReady')
client.once('clientReady', iniciarBot);
client.once('ready', iniciarBot);

// ================== COMANDOS ==================
client.on('messageCreate', (message) => {

    // Evita que el bot responda a sí mismo o a otros bots
    if (message.author.bot) return;

    const texto = message.content.trim();
    const tieneBang = texto.startsWith('!');
    const cmd = quitarAcentos((tieneBang ? texto.slice(1) : texto).trim().toLowerCase());

    // ================== COMANDOS DE ROBOS ==================
    if (tieneBang) {
        const userId = message.author.id;

        // !COMANDOS
        if (cmd === 'comandos') {
            return message.reply(`
**🚚 FURGONETAS**

\`!tacticos\` - Camión de Accesorio Tácticos
\`!piezas\` - Furgoneta de Piezas de Armas
\`!cultivo\` - Furgoneta de Cultivo
\`!gruppe6\` - Furgón Gruppe6
\`!electronica\` - Furgoneta de Electrónica
\`!materiales\` - Camión de Materiales
\`!farmaceutico\` - Camión Farmacéutico
\`!municion\` - Furgoneta de Munición
\`!armeria\` - Furgoneta de Armería

**📋 ROBOS**

\`!joyeria\` - Joyería
\`!gun\` - Gun Store
\`!pawnshop\` - PawnShop
\`!maritimo\` - Maritimo
\`!almacen\` - Almacén

**🎯 QUESTS**

\`!ayawaska\` - Ayawaska
\`!portaaviones\` - Portaaviones
\`!yate\` - Yate
\`!moneda\` - Moneda: Sede TheLost
\`!stab\` - Cajas: Stab City TheLost
\`!elysian\` - Elysian Field: Caja TheLost
\`!cypress\` - Cypress Flats: Caja TheLost
\`!davis\` - Davis Quartz: Caja TheLost
\`!subteraneo\` - Subteraneo
\`!mercachifle\` - Mercachifle
\`!mecanico\` - Robo al mecanico del norte
\`!obreros\` - Obreros
\`!weedrun\` - Weedrun (cada 4h)
\`!aereo\` - Aéreo (cada 8h, personal)
\`!bigtoni\` - Bigtoni

**🌱 AVISOS APARTE**

\`!cosecha\` - Avisa cada 2h 4 veces
\`!duplicado\` - Para el duplicado normal
\`!duplicado2h\` - Para el duplicado de 2 horas

**📊 OTROS COMANDOS**

\`!robos\` - Estado de los robos y quests.
\`!furgos\` - Estado de las furgonetas.
\`!clear nombre\` - Cancela el temporizador de un robo.
\`!comandos2\` - Muestra las misiones.
            `);
        }

        // !COMANDOS2: misiones
        if (cmd === 'comandos2') {
            return message.reply(`
**🎯 MISIONES**

\`!setas\` - Setas
\`!casa\` - Casa
\`!bici\` - Bici
\`!carrera\` - Carrera
\`!farmacia\` - Farmacia
\`!tumbas\` - Tumbas
\`!rabino\` - Rabino

**📊 OTROS COMANDOS**

\`!misiones\` - Muestra el estado de tus misiones y sus cooldowns.
\`!clear nombre\` - Cancela el temporizador de una misión.
            `);
        }

        // ---------- MISIONES (personales) ----------
        if (misionesPermitidas(message)) {

            // !MISIONES (también !mision): solo salen las tuyas
            if (cmd === 'misiones' || cmd === 'mision') {
                const mias = (cargarDatos().misiones || {})[userId] || {};
                const ahora = Date.now();

                const lineas = MISIONES.map(nombre => {
                    const m = mias[nombre];
                    const hora = m && m.tirado ? ` | tirado ${formatearHora(m.tirado)}` : '';

                    if (!m || !m.activa || !m.proximo || ahora >= m.proximo) {
                        return `✅ ${nombre}: Disponible${hora}`;
                    }

                    return `❌ ${nombre}: CD ${formatearTiempo(m.proximo - ahora)}${hora}`;
                });

                return message.reply(lineas.join('\n'));
            }

            // !SETAS, !CASA, !BICI, !CARRERA, !FARMACIA, !TUMBAS, !RABINO
            if (MISIONES.includes(cmd)) {
                const datos = cargarDatos();
                if (!datos.misiones) datos.misiones = {};

                const mias = datos.misiones[userId] || {};
                const previo = mias[cmd];
                const yaActivo = previo && previo.activa && Date.now() < previo.proximo;
                const ahora = Date.now();

                mias[cmd] = {
                    tirado: ahora,
                    proximo: ahora + MISION_COOLDOWN_MS,
                    aviso: ahora + MISION_AVISO_MS,
                    avisado: false,
                    activa: true,
                    canal: message.channel.id
                };

                datos.misiones[userId] = mias;
                guardarDatos(datos);

                return message.reply(yaActivo
                    ? `Hecho ✅ ${cmd}. Reinicio el contador, te aviso en 21h 30min`
                    : `En 21h 30min te aviso para ${cmd}. Cuando lo vuelvas a hacer tira !${cmd} otra vez, o !clear ${cmd} para cancelar.`);
            }
        }

        // !ROBOS y !FURGOS (compartidos: salen los de todo el servidor)
        if (cmd === 'robos' || cmd === 'furgos') {
            const datos = cargarDatos();
            const robos = datos.robos || {};
            const ahora = Date.now();
            const esFurgos = cmd === 'furgos';

            const nombres = Object.keys(ROBOS).filter(n => FURGONETAS.includes(n) === esFurgos);

            const lineas = nombres.map(nombre => {
                const r = robos[nombre];
                const hora = r && r.tirado
                    ? ` | tirado ${formatearHora(r.tirado)}`
                    : '';

                if (!r || !r.activa || !r.proximo || ahora >= r.proximo) {
                    return `✅ ${nombre}: Disponible${hora}`;
                }

                const faltan = Math.ceil((r.proximo - ahora) / 86400000);

                return `❌ ${nombre}: CD ${faltan} ${faltan === 1 ? 'día' : 'días'}${hora}`;
            });

            if (!esFurgos) {
                // Temporizadores de horas
                for (const [nombre, dur] of Object.entries(TEMPORIZADORES)) {
                    const t = robos[nombre];

                    const horaT = t && t.proximo
                        ? ` | tirado ${formatearHora(t.proximo - dur)}`
                        : '';

                    if (!t || !t.activa || !t.proximo || ahora >= t.proximo) {
                        lineas.push(`✅ ${nombre}: Disponible${horaT}`);
                    } else {
                        lineas.push(`❌ ${nombre}: CD ${formatearTiempo(t.proximo - ahora)}${horaT}`);
                    }
                }

                // Aéreo: es personal, aquí sale el tuyo
                const a = (datos.usuarios[userId] || {}).aereo;
                const horaA = a && a.proximo
                    ? ` | tirado ${formatearHora(a.proximo - RECORDATORIOS.aereo.cadaMs)}`
                    : '';

                if (!a || !a.activa || !a.proximo || ahora >= a.proximo) {
                    lineas.push(`✅ aereo: Disponible${horaA}`);
                } else {
                    lineas.push(`❌ aereo: CD ${formatearTiempo(a.proximo - ahora)}${horaA}`);
                }
            }

            return message.reply(lineas.join('\n'));
        }

        // !CLEAR NOMBRE
        if (cmd.startsWith('clear ')) {
            const nombre = nombreReal(cmd.slice(6).trim().replace(/^!/, ''));

            // Misiones: son personales
            if (MISIONES.includes(nombre) && misionesPermitidas(message)) {
                const datos = cargarDatos();
                const m = ((datos.misiones || {})[userId] || {})[nombre];

                if (!m || !m.activa) {
                    return message.reply(`${nombre} ya estaba parado`);
                }

                m.activa = false;
                guardarDatos(datos);

                return message.reply(
                    `El temporizador de !${nombre} se ha eliminado, tíralo de nuevo para que funcione`
                );
            }

            const todos = [
                ...Object.keys(ROBOS),
                ...Object.keys(TEMPORIZADORES),
                ...Object.keys(RECORDATORIOS)
            ];

            if (!todos.includes(nombre)) {
                return message.reply(`Ese robo no existe. Usa: ${todos.join(', ')}`);
            }

            const datos = cargarDatos();

            // Robos y temporizadores son compartidos; cosecha y duplicados son de cada usuario
            const r = (esRobo(nombre) || esTemporizador(nombre))
                ? datos.robos[nombre]
                : (datos.usuarios[userId] || {})[nombre];

            if (!r || !r.activa) {
                return message.reply(`${nombre} ya estaba parado`);
            }

            r.activa = false;
            guardarDatos(datos);

            return message.reply(
                `El temporizador de !${nombre} se ha eliminado, tíralo de nuevo para que funcione`
            );
        }

        // !COSECHA (también !cosechado), !DUPLICADO, !DUPLICADO2H
        const nombreRec = nombreReal(cmd);
        if (esRecordatorio(nombreRec)) {
            const conf = RECORDATORIOS[nombreRec];
            const datos = cargarDatos();
            const misRobos = datos.usuarios[userId] || {};
            const yaActivo = misRobos[nombreRec] && misRobos[nombreRec].activa;

            misRobos[nombreRec] = {
                proximo: Date.now() + conf.cadaMs,
                enviados: 0,
                activa: true,
                canal: message.channel.id
            };

            datos.usuarios[userId] = misRobos;
            const ok = guardarDatos(datos);

            if (!ok) {
                return message.reply('⚠️ No he podido guardar el temporizador (error de disco). Avisa al admin del bot.');
            }

            return message.reply(`${yaActivo ? 'Reinicio el contador. ' : ''}${conf.inicio}`);
        }

        // !MERCACHIFLE, !BIGTONI, !WEEDRUN (compartidos por todo el servidor)
        if (esTemporizador(cmd)) {
            const datos = cargarDatos();

            const yaActivo = datos.robos[cmd] && datos.robos[cmd].activa;
            const horas = TEMPORIZADORES[cmd] / 3600000;
            const ahora = Date.now();

            datos.robos[cmd] = {
                tirado: ahora,
                proximo: ahora + TEMPORIZADORES[cmd],
                activa: true,
                canal: message.channel.id,
                por: userId
            };

            const ok = guardarDatos(datos);

            if (!ok) {
                return message.reply('⚠️ No he podido guardar el temporizador (error de disco). Avisa al admin del bot.');
            }

            return message.reply(yaActivo
                ? `Hecho ✅ ${cmd}. Reinicio el contador, te aviso en ${horas} horas exactas`
                : `En ${horas} horas exactas te aviso para el ${cmd}. Cuando lo vuelvas a hacer tira !${cmd} otra vez para reiniciar el contador.`);
        }

        // !GUN, !MECANICO, !YATE, ETC. (compartidos por todo el servidor)
        if (esRobo(cmd)) {
            const datos = cargarDatos();

            // "En marcha" = activo y todavía dentro del cooldown
            const previo = datos.robos[cmd];
            const yaActivo = previo && previo.activa && Date.now() < previo.proximo;

            const tirado = Date.now();
            const proximo = sumarDiasMadrid(tirado, ROBOS[cmd]);

            datos.robos[cmd] = {
                tirado,
                proximo,
                aviso1: aviso1De(proximo),
                aviso1Enviado: false,
                exactoEnviado: false,
                activa: true,
                canal: message.channel.id,
                por: userId
            };

            const ok = guardarDatos(datos);

            if (!ok) {
                return message.reply('⚠️ No he podido guardar el temporizador (error de disco). Avisa al admin del bot.');
            }

            return message.reply(yaActivo
                ? `Hecho ✅ ${cmd}. Reinicio el contador, te aviso en ${ROBOS[cmd]} días`
                : `En ${ROBOS[cmd]} días te aviso para el ${cmd}. Cuando lo vuelvas a hacer tira !${cmd} otra vez, o !clear ${cmd} para cancelar.`);
        }
    }

    // ================== PRUEBADOWN ==================
    if (cmd === 'pruebadown') {
        message.reply('Prueba iniciada, te aviso en 30 segundos...');

        setTimeout(() => {
            message.channel.send({
                content: '¡La prueba de 30 segundos ha terminado!',
                allowedMentions: { parse: ['everyone'] }
            });
        }, 30000);
    }

    // ================== RESUMENDOWN ==================
    if (cmd === 'resumendown') {
        message.reply('En 1 hora te aviso, si no estas te violo');

        setTimeout(() => {
            message.channel.send(`<@${message.author.id}> Rota el resumen nigga`);
        }, 3600000);
    }

    // ================== POSTULAR ==================
    if (cmd === 'postular') {
        message.reply(`Estas son unas preguntas que los moderadores decidimos saber antes de que quieras formar parte de esta moderación.

-1: ¿Qué edad tienes?

-2: ¿Qué te motiva a querer formar parte del equipo de moderación de este canal en particular?

-3: ¿Tienes experiencia previa como moderador en Twitch u otras plataformas similares? Si la respuesta es ¨si¨, en que canales has moderado?

-4: ¿Cómo manejarías las críticas o quejas de los espectadores sobre las decisiones de moderación tomadas por ti o por otros moderadores?

-5: ¿Dispones de PC?

-6: Adjunta nombre de usuario de Twitch y Kick.

-7: ¿Dispones de todo el stream para moderar?

-8: Si estas tu solo moderando el chat y varios usuarios comenzaron a decir comentarios racistas, machistas e insultos hacía xParga, stremears, players, etc... ¿Cómo retomarías el control del chat, que acciones tomarías en contra de los responsables y como harías para que no se vuelva a repetir?

[Esto es mas un aviso que otra cosa, al adjuntar tu cuenta de Twitch y Kick, revisaremos la actividad que tienes, esto quiere decir que si tienes 3 mensajes y no eres tan activo en el canal bajan mas las probabilidades de entrar en la moderación, esto no quiere decir que no puedas pero la actividad se toma mucho en cuenta]
**Cuando respondas todas las preguntas escribe "postule"**`);
    }

    // ================== POSTULE ==================
    if (cmd === 'postule') {
        message.reply(`🔴Gracias por postular los resultados se darán los próximos días por el canal de ⁠📢┃𝐀𝐧𝐮𝐧𝐜𝐢𝐨s 🔴`);
    }
});

// ================== INICIO ==================
(async () => {
    await cargarInicial();
    await client.login(process.env.DISCORD_TOKEN || process.env.TOKEN);
})();
