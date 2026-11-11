import { scrypt } from "node:crypto";

// Isolated fixed-cost derivation: cancellation kills this child and waits for
// process closure, rather than leaving native crypto work behind a rejected race.
process.once("message", (input: { secret: Buffer; salt: Buffer }) => {
  scrypt(
    input.secret,
    input.salt,
    32,
    {
      N: 131072,
      r: 8,
      p: 1,
      maxmem: 268435456,
    },
    (error, key) => {
      input.secret.fill(0);
      if (error) {
        process.exitCode = 1;
        process.disconnect();
        return;
      }
      process.send?.(key, () => {
        key.fill(0);
        process.disconnect();
      });
    },
  );
});
