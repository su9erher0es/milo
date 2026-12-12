import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "觅络 Milo",
  description:
    "觅络 Milo：采集资源站接口、自定义分类菜单、生成影视仓 / TVBox 订阅。所有配置只保存在浏览器本地。",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
