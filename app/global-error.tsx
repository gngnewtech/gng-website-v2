"use client";

import ErrorView from "./error";

// 根布局（layout / SiteChrome）本身出错时用这个；内容和 app/error.tsx 一样
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>
        <ErrorView error={error} reset={reset} />
      </body>
    </html>
  );
}
