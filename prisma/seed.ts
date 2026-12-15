import { prisma } from "../src/lib/db";
import { seedDatabase } from "../src/lib/seed";

seedDatabase()
  .then(async () => {
    console.log("Seed complete: 3 doctors, 8 users, 3 appointments.");
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (e) => {
    console.error("Seed failed:", e);
    await prisma.$disconnect().catch(() => undefined);
    process.exit(1);
  });
