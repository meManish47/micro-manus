import { Pool } from 'pg'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '../generated/prisma/client'

function createPrismaClient() {
  // Parse the URL manually and build a PoolConfig object.
  // We avoid passing the connection string directly to pg.Pool because
  // pg-connection-string v2 treats sslmode=require as verify-full, which
  // rejects Supabase's self-signed pooler certificate.
  const url = new URL(process.env.DATABASE_URL!)

  const pool = new Pool({
    host:     url.hostname,
    port:     parseInt(url.port, 10),
    database: url.pathname.slice(1),       // strip leading /
    user:     decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    ssl:      { rejectUnauthorized: false }, // encrypted but skip cert chain check
    max:      5,
  })

  const adapter = new PrismaPg(pool)
  return new PrismaClient({ adapter })
}

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient }

export const prisma = globalForPrisma.prisma ?? createPrismaClient()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma

