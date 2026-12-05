#pragma once

// Served at / when the LittleFS image has no index.html yet.
static const char kFallbackPage[] = R"HTML(<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ESP32 servo</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:2rem auto;padding:0 1rem;line-height:1.5}code{background:#eee;padding:0 .25rem}</style>
</head>
<body>
<h1>ESP32 servo is running</h1>
<p>The control page has not been uploaded to this board yet. From the repo's <code>firmware/</code> folder, run:</p>
<p><code>pio run -e app -t uploadfs</code></p>
<p>Then reload this page.</p>
</body>
</html>
)HTML";
