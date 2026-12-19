# Shatterhand — Edición Remasterizada (BYOR · Android APK)

Frontend moderno para Android (y navegador) diseñado con estética de consola actual (**glassmorphism oscuro**, tarjetas y animaciones fluidas) para jugar a tu propia copia legal de **Shatterhand (NES)** con traducción al español en memoria, mejoras visuales en tiempo real y trucos activables en caliente.

> **Aviso legal:** Este repositorio **no incluye ninguna ROM** ni archivos protegidos por derechos de autor. Al abrir la app por primera vez, selecciona tu propia copia legal `.nes` desde el almacenamiento de tu dispositivo.

## Características principales

- **Modern UI (100% en español):** Pantalla de inicio estilo consola actual con glassmorphism oscuro y **Menú en Caliente** accesible en cualquier momento pulsando **`SELECT + START`** (en pantalla táctil, mando Bluetooth/USB o teclado `Shift + Enter` / `Esc`).
- **Carga de ROM en la app (BYOR):** Selector nativo de archivos `.nes` que guarda tu ROM localmente en el dispositivo y aplica automáticamente en memoria el parche de textos en español si detecta *Shatterhand (EU)*.
- **Mejoras Visuales (en frío y en caliente):**
  - **Shaders:** *Píxel Nítido*, *CRT Clásico (Scanlines + curvatura)*, *CRT Fósforo HD*, *HD Suavizado* y *Matriz LCD Retro*.
  - **Paletas remasterizadas:** *Vibrante HD*, *NES Original*, *NTSC Cálido*, *Cyber Neón* y *OLED Profundo*.
  - **Relación de aspecto:** `4:3`, `16:9` y `Escala Entera`, más sliders en vivo de *Scanlines*, *Brillo* y *Saturación*.
- **Trucos activables en caliente:** Energía Infinita, Vidas Infinitas, Monedas Infinitas, Traje Robot Invencible, Puños Máximo Poder, Cámara Lenta (50%) y Modo Turbo (150%).
- **Guardado Rápido:** 3 ranuras de Save States.
- **Detección automática de mando:** Oculta los controles táctiles en pantalla automáticamente al detectar un mando Bluetooth/USB conectado.

## Cómo compilar el APK (Windows + Android SDK)

Requisitos: **JDK 17+**, **Android SDK** (`platforms/android-35` y `build-tools/35.0.0`).

```powershell
powershell -ExecutionPolicy Bypass -File scripts/build-apk.ps1
```

El APK firmado se genera en `dist/Shatterhand-Remastered-BYOR-ES.apk`.

## Controles

| Acción | Táctil | Mando | Teclado |
|---|---|---|---|
| Mover | Cruceta | D-Pad / Stick | Flechas / WASD |
| Puño (B) | B | X / Cuadrado | Z / K |
| Salto (A) | A | A / Cruz | X / J |
| Select / Start | SELECT / START | Select / Start | Shift / Enter |
| **Menú en Caliente** | **SELECT + START** | **SELECT + START** | **Shift + Enter** o **Esc** |

## Licencia

MIT License. Núcleo de emulación basado en [jsnes](https://github.com/bfirsh/jsnes) (MIT).
