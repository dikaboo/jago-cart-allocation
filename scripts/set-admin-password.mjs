import { createClient } from "@supabase/supabase-js";
import readline from "node:readline";

const authUserId = "2f668a92-5ffa-4948-b550-c547897cf6e1";

if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum tersedia.");
}

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  throw new Error("Jalankan script ini langsung dari terminal interaktif VSCode.");
}

function readHidden(prompt) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    let value = "";

    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    function onData(chunk) {
      for (const character of chunk) {
        if (character === "\u0003") {
          stdout.write("\nDibatalkan.\n");
          process.exit(1);
        }
        if (character === "\r" || character === "\n") {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener("data", onData);
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (character === "\u007f") {
          value = value.slice(0, -1);
        } else {
          value += character;
        }
      }
    }

    stdin.on("data", onData);
  });
}

const password = await readHidden("Password baru: ");
const confirmation = await readHidden("Ulangi password baru: ");

if (password.length < 8) {
  throw new Error("Password minimal 8 karakter.");
}
if (password !== confirmation) {
  throw new Error("Konfirmasi password tidak sama.");
}

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { autoRefreshToken: false, persistSession: false } },
);

const { error } = await admin.auth.admin.updateUserById(authUserId, { password });
if (error) throw error;

console.log("Password admin01 berhasil diubah. Login memakai email baru: andika.fadila@jagocoffee.com");
