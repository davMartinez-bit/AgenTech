import { execFile } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { config } from "./config.js";
import { consultar } from "./db.js";

const ejecutar = promisify(execFile);
const src = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const python = join(src, "worker", ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const HORA = 60 * 60 * 1000;
const opciones = { cwd: src, timeout: 30 * 60 * 1000 };
let corriendo = false;

export function tocaSincronizar(ultima: Date | null, ahora = new Date()): boolean {
  return !ultima || ahora.getTime() - ultima.getTime() >= 24 * HORA;
}

async function paso(nombre: string, args: string[]) {
  try {
    await ejecutar(python, args, opciones);
    console.log(`Bsale: ${nombre} listo`);
  } catch (e) {
    console.error(`Bsale: falló ${nombre}:`, (e as Error).message);
  }
}

// Trae de Bsale el catálogo (y vectoriza los productos nuevos) y las ventas del último mes, cada uno cuando su
// última sincronización correcta tiene más de 24 h. Revisa cada hora y no a una hora fija porque el computador
// no siempre está encendido: apenas se levanta la API se pone al día. Una fila 'en_curso' reciente es otra API
// (o un reinicio de tsx watch) que ya está sincronizando.
async function revisar() {
  if (corriendo) return;
  corriendo = true;
  try {
    const [r] = await consultar<{ catalogo: Date | null; ventas: Date | null; en_curso: boolean | null }>(
      `SELECT max(terminado_en) FILTER (WHERE estado = 'ok' AND recurso = 'catalogo') AS catalogo,
              max(terminado_en) FILTER (WHERE estado = 'ok' AND recurso = 'ventas')   AS ventas,
              bool_or(estado = 'en_curso' AND iniciado_en > now() - interval '1 hour') AS en_curso
         FROM sincronizaciones_bsale`,
    );
    if (r.en_curso) return;
    const script = join(src, "db", "scripts", "sincronizar_bsale.py");
    if (tocaSincronizar(r.catalogo)) {
      await paso("catálogo", [script, "catalogo", "--api", `http://127.0.0.1:${config.puerto}`]);
      await paso("vectorización", [join(src, "worker", "vectorizar.py")]);
    }
    if (tocaSincronizar(r.ventas)) await paso("ventas", [script, "ventas", "--meses", "1"]);
  } catch (e) {
    console.error("Bsale: no se pudo revisar la sincronización:", (e as Error).message);
  } finally {
    corriendo = false;
  }
}

export function programarSincronizacion() {
  if (!process.env.BSALE_ACCESS_TOKEN) return;
  void revisar();
  setInterval(revisar, HORA);
}
