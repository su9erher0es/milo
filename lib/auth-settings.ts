import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { atomicWriteFile, createMutex } from "./atomic-file";
import { dataDir } from "./config";

/**
 * 界面设置的访问口令：保存在 MILO_DATA_DIR 下的 auth.json。
 * 只存 scrypt 带盐哈希与随机会话签名密钥，不存明文；
 * 该文件与 localStorage、备份文件无关，备份导出不会带上它。
 */
type PasswordRecord = { salt: string; hash: string };

type AuthFile = {
  version: number;
  enabled: boolean;
  password: PasswordRecord | null;
  /** 会话签名密钥：每次改口令 / 关闭都重新生成，旧 Cookie 随即失效 */
  secret: string;
  updatedAt: number;
};

/** scrypt 参数：约 16MB 内存 / 数十毫秒一次，调整后需重设口令 */
const KDF = { N: 16384, r: 8, p: 1, keylen: 64 } as const;

const DISABLED: AuthFile = { version: 1, enabled: false, password: null, secret: "", updatedAt: 0 };

const FILE = () => path.join(dataDir(), "auth.json");

// 同一进程内把写操作串行化，避免并发保存互相覆盖
const withLock = createMutex();

function derive(password: string, salt: Buffer, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, { N: KDF.N, r: KDF.r, p: KDF.p }, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
}

/** 读取设置；文件不存在或损坏时按「未启用」处理，保持默认的无鉴权行为 */
export async function loadAuthSettings(): Promise<AuthFile> {
  try {
    const raw = await fs.readFile(FILE(), "utf8");
    const parsed = JSON.parse(raw) as Partial<AuthFile>;
    const password = parsed.password;
    if (
      parsed.enabled === true &&
      password &&
      typeof password.salt === "string" &&
      typeof password.hash === "string" &&
      typeof parsed.secret === "string" &&
      parsed.secret.length > 0
    ) {
      return {
        version: 1,
        enabled: true,
        password: { salt: password.salt, hash: password.hash },
        secret: parsed.secret,
        updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
      };
    }
  } catch {
    // 文件不存在或不是合法 JSON：按未启用处理
  }
  return DISABLED;
}

async function write(file: AuthFile): Promise<void> {
  await fs.mkdir(dataDir(), { recursive: true });
  await atomicWriteFile(FILE(), JSON.stringify(file, null, 2));
}

/** 设置（或修改）访问口令并启用，同时换掉会话签名密钥 */
export async function setAccessPassword(password: string): Promise<void> {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, KDF.keylen);
  await withLock(() =>
    write({
      version: 1,
      enabled: true,
      password: { salt: salt.toString("hex"), hash: hash.toString("hex") },
      secret: randomBytes(32).toString("hex"),
      updatedAt: Date.now(),
    }),
  );
}

/** 关闭访问保护：清除已存口令与签名密钥 */
export async function disableAccessPassword(): Promise<void> {
  await withLock(() =>
    write({ version: 1, enabled: false, password: null, secret: "", updatedAt: Date.now() }),
  );
}

/** 校验口令：重新做一次慢哈希后定长比较，失败一律返回 false */
export async function verifyAccessPassword(input: string): Promise<boolean> {
  const file = await loadAuthSettings();
  if (!file.enabled || !file.password) return false;
  const expected = Buffer.from(file.password.hash, "hex");
  const salt = Buffer.from(file.password.salt, "hex");
  if (expected.length === 0 || salt.length === 0) return false;
  try {
    const actual = await derive(input, salt, expected.length);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
