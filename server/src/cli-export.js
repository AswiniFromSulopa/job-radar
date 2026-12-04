import { buildCombinedWorkbook } from './services/exporter.js';
import { pool } from './db.js';
const out = process.argv[2] || 'exports/jobradar-export-single-sheet.xlsx';
await (await buildCombinedWorkbook()).xlsx.writeFile(out);
console.log('written', out);
await pool.end();
