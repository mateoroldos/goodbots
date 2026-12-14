declare global {
  namespace App {
    interface Error {
      message: string;
      /** Present when the server hit a defect: the log holds its cause under this id. */
      incidentId?: string;
    }
  }
}

export {};
