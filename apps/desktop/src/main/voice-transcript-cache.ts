/**
 * Transcrições prontas, só em memória: o conteúdo das mensagens não vai para o disco.
 * Sobrevive a recarregar a página, hibernar a view e trocar de conversa; some ao fechar o app.
 */
export class VoiceTranscriptCache {
  private readonly items = new Map<string, string>();

  constructor(private readonly limit = 300, private readonly maxLength = 20000) {}

  private key(service: string, language: string, message: string): string {
    return service + "\0" + language + "\0" + message;
  }

  get(service: string, language: string, message: string): string | undefined {
    const key = this.key(service, language, message);
    const text = this.items.get(key);
    if (text === undefined) return undefined;
    // Reinsere para que o descarte comece pelo que não é lido há mais tempo.
    this.items.delete(key);
    this.items.set(key, text);
    return text;
  }

  set(service: string, language: string, message: string, text: string): void {
    if (!text || text.length > this.maxLength) return;
    const key = this.key(service, language, message);
    this.items.delete(key);
    this.items.set(key, text);
    for (const oldest of this.items.keys()) {
      if (this.items.size <= this.limit) break;
      this.items.delete(oldest);
    }
  }

  clearService(service: string): void {
    const prefix = service + "\0";
    for (const key of this.items.keys()) if (key.startsWith(prefix)) this.items.delete(key);
  }
}
