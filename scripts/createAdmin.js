require("dotenv").config();

const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcrypt");
const prisma = new PrismaClient();

async function createAdmin() {
  try{
    const name = "System Admin";
    const email = process.env.ADMIN_EMAIL;
    const password = process.env.ADMIN_PASSWORD;

    if(!email || !password){
      throw new Error("ADMIN_EMAIL and ADMIN_PASSWORD are required.");
    }
    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if(existingUser) {
      throw new Error("This email is already registered.");
    }

    const passwordHash = await bcrypt.hash(password,12);

    await prisma.user.create({
      data:{
        name,
        email,
        passwordHash,
        role: "ADMIN",
      },
    });

    console.log("Admin account created successfully.");
  } catch(error) {
    console.error("Admin creation failed.", error.message);
  } finally{
    await prisma.$disconnect();
  }
}

createAdmin();