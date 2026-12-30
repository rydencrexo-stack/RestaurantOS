import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import JSZip from 'jszip';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '25mb' }));

// Shared server-side Gemini client
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// Safe status endpoint (never exposes secrets)
app.get('/api/integrations/status', (_req, res) => {
  const geminiConfigured = Boolean(
    process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
  );
  const whatsappConfigured = Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
  );
  res.json({ geminiConfigured, whatsappConfigured });
});

// AI Menu Scanning endpoint (Server-side Gemini API using Interactions API)
app.post('/api/scan-menu', async (req, res) => {
  try {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Gemini API is not configured on the server. Add GEMINI_API_KEY to your environment secrets.',
      });
      return;
    }

    const { images } = req.body as {
      images?: Array<{ mimeType: string; data: string; name?: string }>;
    };

    if (!Array.isArray(images) || images.length === 0) {
      res.status(400).json({ error: 'Upload at least one menu image to scan.' });
      return;
    }
    if (images.length > 10) {
      res.status(400).json({ error: 'Maximum 10 menu pages per scan.' });
      return;
    }

    const allowedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
    const contentBlocks: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    > = [];

    for (const img of images) {
      if (!img || typeof img.data !== 'string' || typeof img.mimeType !== 'string') {
        res.status(400).json({ error: 'Invalid image payload.' });
        return;
      }
      if (!allowedMimeTypes.has(img.mimeType)) {
        res.status(400).json({ error: `Unsupported image type: ${img.mimeType}` });
        return;
      }
      const cleanBase64 = img.data.replace(/^data:[^;]+;base64,/, '');
      contentBlocks.push({
        type: 'image',
        mime_type: img.mimeType,
        data: cleanBase64,
      });
    }

    contentBlocks.push({
      type: 'text',
      text:
        'Extract EVERY menu item visible across all uploaded restaurant menu pages. ' +
        'For each dish, identify: name, description, category, numeric price (0 if unreadable), ' +
        'dietary classification ("veg", "non_veg", "egg", "vegan", or "unknown"), ' +
        'variants (array of { name, price }), addOns (array of { name, price }), ' +
        'notes (any extra visible info like spice level or serving size), ' +
        'needsReview (true if price, name, or dietary tag is uncertain or blurry), ' +
        'and reviewReason (short note explaining why review is needed, empty if clear). ' +
        'Never invent dishes or prices that are not visible on the pages.',
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: contentBlocks,
      system_instruction:
        'You are a precise restaurant menu digitization parser. Return only items clearly visible in the uploaded menu images. Mark any uncertain price, blurred name, or ambiguous dietary classification with needsReview: true.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  description: { type: 'string' },
                  category: { type: 'string' },
                  price: { type: 'number' },
                  dietary: {
                    type: 'string',
                    enum: ['veg', 'non_veg', 'egg', 'vegan', 'unknown'],
                  },
                  variants: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        name: { type: 'string' },
                        price: { type: 'number' },
                      },
                      required: ['name', 'price'],
                    },
                  },
                  addOns: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        name: { type: 'string' },
                        price: { type: 'number' },
                      },
                      required: ['name', 'price'],
                    },
                  },
                  notes: { type: 'string' },
                  needsReview: { type: 'boolean' },
                  reviewReason: { type: 'string' },
                },
                required: ['name', 'category', 'price', 'dietary', 'needsReview'],
              },
            },
          },
          required: ['items'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || '{"items":[]}';
    const parsed = JSON.parse(rawText) as { items: unknown[] };
    res.json({ items: Array.isArray(parsed.items) ? parsed.items : [] });
  } catch (err) {
    console.error('Menu scan error:', err);
    const message = err instanceof Error ? err.message : 'Failed to scan menu images.';
    res.status(500).json({ error: message });
  }
});

// Real WhatsApp Business Platform API integration (never simulates delivery)
app.post('/api/whatsapp/send-invoice', async (req, res) => {
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const apiVersion = process.env.WHATSAPP_API_VERSION || 'v21.0';

  if (!token || !phoneNumberId) {
    res.status(503).json({
      configured: false,
      sent: false,
      error:
        'WhatsApp Business Platform credentials are missing. Configure WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in your server environment variables.',
    });
    return;
  }

  try {
    const {
      toPhone,
      restaurantName,
      invoiceNumber,
      customerName,
      totalAmount,
      currencySymbol,
      itemsSummary,
      tableNumber,
    } = req.body as {
      toPhone?: string;
      restaurantName?: string;
      invoiceNumber?: string;
      customerName?: string;
      totalAmount?: number;
      currencySymbol?: string;
      itemsSummary?: string;
      tableNumber?: string;
    };

    if (!toPhone || typeof toPhone !== 'string') {
      res.status(400).json({ configured: true, sent: false, error: 'Customer phone number is required.' });
      return;
    }

    const sanitizedPhone = toPhone.replace(/[^\d]/g, '');
    if (sanitizedPhone.length < 8 || sanitizedPhone.length > 15) {
      res.status(400).json({
        configured: true,
        sent: false,
        error: 'Phone number must contain 8 to 15 digits including country code.',
      });
      return;
    }

    const messageText = [
      `${restaurantName || 'Restaurant'} — Invoice ${invoiceNumber || ''}`.trim(),
      `Customer: ${customerName || 'Guest'} | Table: ${tableNumber || '-'}`,
      itemsSummary ? `\nItems:\n${itemsSummary}` : '',
      `\nTotal Payable: ${currencySymbol || '₹'}${Number(totalAmount || 0).toFixed(2)}`,
      '\nThank you for dining with us.',
    ]
      .filter(Boolean)
      .join('\n');

    const endpoint = `https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(phoneNumberId)}/messages`;
    const waResponse = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: sanitizedPhone,
        type: 'text',
        text: { body: messageText },
      }),
    });

    const data = await waResponse.json().catch(() => ({}));
    if (!waResponse.ok) {
      const apiErr = (data as { error?: { message?: string } })?.error?.message || 'WhatsApp API rejected the message.';
      res.status(waResponse.status).json({
        configured: true,
        sent: false,
        error: apiErr,
      });
      return;
    }

    res.json({
      configured: true,
      sent: true,
      messageId: (data as { messages?: Array<{ id?: string }> })?.messages?.[0]?.id || null,
    });
  } catch (err) {
    console.error('WhatsApp send error:', err);
    res.status(502).json({
      configured: true,
      sent: false,
      error: err instanceof Error ? err.message : 'Network error calling WhatsApp Business API.',
    });
  }
});

// Downloadable Project ZIP archive (strictly excludes secrets, .env, node_modules, dist)
app.get('/api/export-zip', async (_req, res) => {
  try {
    const zip = new JSZip();
    const projectRoot = path.resolve(__dirname);

    const allowedTopFiles = [
      'package.json',
      'tsconfig.json',
      'vite.config.ts',
      'index.html',
      'server.ts',
      '.env.example',
      '.gitignore',
      'README.md',
      'metadata.json',
      'firebase-blueprint.json',
      'firestore.rules',
      'security_spec.md',
    ];

    const allowedDirs = ['src', 'supabase', 'docs', 'public'];
    const skipNames = new Set(['node_modules', 'dist', '.git', '.env', '.env.local', 'firebase-applet-config.json']);

    const addFileSafe = (absPath: string, zipRelPath: string) => {
      const resolved = path.resolve(absPath);
      if (!resolved.startsWith(projectRoot + path.sep)) return;
      if (skipNames.has(path.basename(resolved))) return;
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return;
      const content = fs.readFileSync(resolved);
      zip.file(zipRelPath, content);
    };

    const addDirRecursive = (dirAbs: string, dirRel: string) => {
      const resolvedDir = path.resolve(dirAbs);
      if (!resolvedDir.startsWith(projectRoot + path.sep) || !fs.existsSync(resolvedDir)) return;
      const entries = fs.readdirSync(resolvedDir, { withFileTypes: true });
      for (const entry of entries) {
        if (skipNames.has(entry.name)) continue;
        const entryAbs = path.join(resolvedDir, entry.name);
        const entryRel = path.posix.join(dirRel, entry.name);
        if (entry.isDirectory()) {
          addDirRecursive(entryAbs, entryRel);
        } else if (entry.isFile()) {
          addFileSafe(entryAbs, entryRel);
        }
      }
    };

    for (const fileName of allowedTopFiles) {
      addFileSafe(path.join(projectRoot, fileName), fileName);
    }
    for (const dirName of allowedDirs) {
      addDirRecursive(path.join(projectRoot, dirName), dirName);
    }

    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="mise-restaurant-saas-source.zip"');
    res.send(buffer);
  } catch (err) {
    console.error('Export ZIP error:', err);
    res.status(500).json({ error: 'Failed to generate project archive.' });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Mise server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
