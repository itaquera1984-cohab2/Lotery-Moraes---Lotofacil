import express from 'express';
import { createServer as createViteServer } from 'vite';
import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, 'lottery.db');

let db: any;
let isReadOnly = true; // Forçando read-only para ambiente de produção (Vercel)
let memoryDraws: any[] = []; // Fallback para st.session_state (memória RAM)

try {
  // Abre o banco apenas em modo leitura (read-only) para evitar bloqueios na Vercel
  db = new Database(dbPath, { readonly: true });
} catch (err) {
  console.error('Falha crítica ao abrir o banco de dados. Operando 100% em memória.', err);
  db = null;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // API Routes
  
  // Get all draws
  app.get('/api/draws', (req, res) => {
    try {
      let dbDraws: any[] = [];
      if (db) {
        const rows = db.prepare('SELECT * FROM draws ORDER BY id ASC').all();
        dbDraws = rows.map((row: any) => ({
          id: row.id,
          date: row.date,
          numbers: JSON.parse(row.numbers)
        }));
      }
      
      // Soma os concursos base (DB) com os novos inseridos na sessão (RAM)
      const allDraws = [...dbDraws, ...memoryDraws].sort((a, b) => a.id - b.id);
      res.json(allDraws);
    } catch (error) {
      console.error('Error fetching draws:', error);
      res.status(500).json({ error: 'Failed to fetch draws' });
    }
  });

  // Add new draws (bulk or single)
  app.post('/api/draws', (req, res) => {
    try {
      const newDraws = req.body; // Expecting array of { id, date, numbers }
      
      if (!Array.isArray(newDraws)) {
        return res.status(400).json({ error: 'Input must be an array of draws' });
      }

      let addedCount = 0;

      // Salva diretamente na memória RAM (session_state equivalente)
      for (const draw of newDraws) {
        const existsInDb = db ? db.prepare('SELECT 1 FROM draws WHERE id = ?').get(draw.id) : false;
        const existsInMemory = memoryDraws.some(d => d.id === draw.id);
        
        if (!existsInDb && !existsInMemory) {
          memoryDraws.push({
            id: draw.id,
            date: draw.date,
            numbers: draw.numbers
          });
          addedCount++;
        }
      }
      
      // Return updated full list
      let dbDraws: any[] = [];
      if (db) {
        const rows = db.prepare('SELECT * FROM draws ORDER BY id ASC').all();
        dbDraws = rows.map((row: any) => ({
          id: row.id,
          date: row.date,
          numbers: JSON.parse(row.numbers)
        }));
      }
      const allDraws = [...dbDraws, ...memoryDraws].sort((a, b) => a.id - b.id);

      let message = '';
      if (addedCount > 0) {
        message = 'Resultado adicionado para análise nesta sessão';
      } else {
        message = 'Nenhum novo concurso adicionado (duplicados ignorados)';
      }

      res.json({ 
        message,
        data: allDraws 
      });

    } catch (error) {
      console.error('Error adding draws:', error);
      res.status(500).json({ error: 'Failed to add draws' });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Serve static files in production
    app.use(express.static(path.join(__dirname, 'dist')));
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
