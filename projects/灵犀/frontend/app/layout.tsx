import "./globals.css";
export const metadata = {
  title: "灵犀 · Mac 助手",
  description: "说出指令，让 Mac 搜片或打开腾讯会议。",
};
export const viewport = {
  themeColor: "#06070f",
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
