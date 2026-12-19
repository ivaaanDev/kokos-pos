/** Fallo esperado al imprimir. `reason` va al log; `message` se le muestra a quien está en la caja. */
export class PrintError extends Error {
  constructor(
    readonly reason: string,
    message: string,
    /** No se sabe si el trabajo llegó a la cola (el proceso no terminó): puede salir más tarde. */
    readonly uncertain = false,
  ) {
    super(message);
    this.name = 'PrintError';
  }
}
