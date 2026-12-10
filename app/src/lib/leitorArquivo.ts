// Extrai texto de PDFs (pdf.js) e imagens (OCR com tesseract.js) no próprio
// navegador — sem servidor e sem custo de API.

export async function textoDoPdf(arquivo: Blob): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: await arquivo.arrayBuffer() }).promise;
  const paginas: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const pag = await doc.getPage(p);
    const conteudo = await pag.getTextContent();
    // Reconstrói as linhas agrupando itens pela coordenada Y
    const linhas = new Map<number, { x: number; s: string }[]>();
    for (const it of conteudo.items as { str: string; transform: number[]; hasEOL?: boolean }[]) {
      if (!it.str?.trim()) continue;
      const y = Math.round(it.transform[5] / 3) * 3;
      if (!linhas.has(y)) linhas.set(y, []);
      linhas.get(y)!.push({ x: it.transform[4], s: it.str });
    }
    const ordenadas = [...linhas.entries()].sort((a, b) => b[0] - a[0]);
    paginas.push(ordenadas.map(([, itens]) => itens.sort((a, b) => a.x - b.x).map((i) => i.s).join(' ')).join('\n'));
  }
  return paginas.join('\n');
}

export async function textoDaImagem(arquivo: Blob, progresso?: (p: number) => void): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('por', 1, {
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') progresso?.(m.progress);
    },
  });
  try {
    const { data } = await worker.recognize(arquivo);
    return data.text;
  } finally {
    await worker.terminate();
  }
}

export async function extrairTexto(arquivo: File, progresso?: (p: number) => void): Promise<string> {
  const nome = arquivo.name.toLowerCase();
  if (arquivo.type === 'application/pdf' || nome.endsWith('.pdf')) return textoDoPdf(arquivo);
  if (arquivo.type.startsWith('image/')) return textoDaImagem(arquivo, progresso);
  return arquivo.text();
}
