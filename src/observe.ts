import { createObserveModule } from '@nestjs/observe';

/** Dùng chung cho AppModule (module) và main.ts (instrument). */
export const { ObserveModule, ObserveInstrument } = createObserveModule();
