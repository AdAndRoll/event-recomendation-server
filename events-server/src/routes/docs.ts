import { Router } from "express";
import { dirname } from "node:path";

const router = Router();
const assetRoot = dirname(require.resolve("swagger-ui-dist/swagger-ui-bundle.js"));

router.get("/", (_req, res) => {
  res.type("html").send(`<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Recommendation Server API</title>
  <link rel="stylesheet" href="/docs/swagger-ui.css">
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="/docs/swagger-ui-bundle.js"></script>
  <script>
    SwaggerUIBundle({ url: "/openapi.json", dom_id: "#swagger-ui", validatorUrl: null });
  </script>
</body>
</html>`);
});

for (const filename of ["swagger-ui.css", "swagger-ui-bundle.js"]) {
  router.get(`/${filename}`, (_req, res) => res.sendFile(filename, { root: assetRoot }));
}

export default router;
