/** Fallo esperado al imprimir. `reason` va al log; `message` se le muestra a quien hace la prueba. */
export class PrintError extends Error {
  constructor(readonly reason: string, message: string) {
    super(message);
    this.name = 'PrintError';
  }
}
