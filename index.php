<?php
declare(strict_types=1);

$message = "Hello, world!";
?>
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Hello, PHP</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <style>
      body { font-family: system-ui, -apple-system, Segoe UI, Roboto, Ubuntu, "Helvetica Neue", Arial, sans-serif; margin: 2rem; }
      .box { font-size: 2rem; }
    </style>
  </head>
  <body>
    <div class="box"><?php echo htmlspecialchars($message, ENT_QUOTES, 'UTF-8'); ?></div>
  </body>
</html>

