<p align="center">
  <img src="docs/banner.svg" alt="Shatterhand Remastered Android BYOR Banner" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/laretrocueva/shatterhand-remastered-android/releases/latest">
    <img src="https://img.shields.io/github/v/release/laretrocueva/shatterhand-remastered-android?style=for-the-badge&logo=android&color=00e5ff&labelColor=0b1324" alt="Última Release" />
  </a>
  <img src="https://img.shields.io/badge/Android-7.0%2B%20(API%2024)-00e676?style=for-the-badge&logo=android&logoColor=white&labelColor=0b1324" alt="Android 7.0+" />
  <img src="https://img.shields.io/badge/Windows-x64%20Nativo%20Rust-0078d6?style=for-the-badge&logo=windows&logoColor=white&labelColor=0b1324" alt="Windows x64 Nativo" />
  <img src="https://img.shields.io/badge/Idioma-Espa%C3%B1ol-ffb703?style=for-the-badge&labelColor=0b1324" alt="Español" />
  <img src="https://img.shields.io/badge/BYOR-Sin%20ROM%20Incluida-ff2e63?style=for-the-badge&labelColor=0b1324" alt="BYOR Sin ROM" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/Licencia-MIT-7c4dff?style=for-the-badge&labelColor=0b1324" alt="Licencia MIT" />
  </a>
</p>

<p align="center">
  <b>Frontend remasterizado para Android con estética de consola actual (Glassmorphism oscuro), parche de textos al español al vuelo, shaders en tiempo real, trucos en caliente y detección automática de mando para tu propia copia legal de <i>Shatterhand (NES)</i>.</b>
</p>

<p align="center">
  <a href="https://github.com/laretrocueva/shatterhand-remastered-android/releases/latest">
    <img src="https://img.shields.io/badge/%E2%AC%87%EF%B8%8F%20DESCARGAR%20APK%20(ANDROID)%20%2B%20EXE%20(PC)-v1.3.3-00e5ff?style=for-the-badge&labelColor=091122" alt="Descargar APK y EXE" />
  </a>
</p>

---

> [!IMPORTANT]
> **Aviso Legal (BYOR — Bring Your Own ROM):** Este repositorio y el APK publicado en *Releases* **no contienen ninguna ROM comercial ni material con derechos de autor**. Al abrir la app por primera vez, selecciona tu propia copia legal `.nes` desde el almacenamiento de tu teléfono.

---

## ✨ Características Principales

| Módulo | Detalles |
|---|---|
| 🎨 **Modern UI tipo Consola** | Interfaz en español con **glassmorphism oscuro**, tarjetas luminosas, animaciones fluidas y vibración háptica nativa. |
| 🔥 **Menú en Frío y en Caliente** | Configura todo antes de jugar o abre el overlay en cualquier instante pulsando **`SELECT + START`** simultáneamente. |
| ✦ **Mejoras Visuales en Vivo** | 5 shaders (*Píxel Nítido*, *CRT Clásico*, *CRT Fósforo HD*, *HD Suavizado*, *Matriz LCD*), 5 paletas remasterizadas (*Vibrante HD*, *NES Original*, *NTSC Cálido*, *Cyber Neón*, *OLED Profundo*), relación de aspecto (`4:3`, `16:9`, `Escala Entera`) y sliders de *Scanlines*, *Brillo* y *Saturación*. |
| ⚡ **Trucos en Caliente** | Interruptores instantáneos sobre la RAM del juego sin necesidad de reiniciar la partida. |
| 文 **Parche Español Automático** | Al cargar *Shatterhand (EU)*, traduce en memoria textos del juego (`JUGAR`, `SEGUIR`, `FIN`, `PUNT.`, `VIDA`, `JEFE A..F`, `CREDITOS`, etc.) con opción de volver al idioma original. |
| 🎮 **Detección Automática de Mando** | Compatible con mandos Bluetooth/USB (Gamepad API). **Oculta automáticamente los controles táctiles** al detectar un mando y los restaura al desconectarlo. |
| 💾 **Guardado Rápido** | 3 ranuras independientes de *Save States* accesibles desde el menú en caliente. |

---

## 📲 Instalación Rápida (Android y Windows PC)

### Android (`.apk`)
1. Descarga **`Shatterhand-Remastered-BYOR-ES.apk`** desde [**Releases**](https://github.com/laretrocueva/shatterhand-remastered-android/releases/latest).
2. Instálalo en tu móvil o consola Android (aparecerá como **Shatterhand BYOR**).
3. Pulsa **Cargar ROM (.nes)** y selecciona tu copia legal `.nes`.

### Windows PC — Nativo Puro en Rust (`.exe`)
1. Descarga **`Shatterhand-Remastered-BYOR-PC.exe`** desde [**Releases**](https://github.com/laretrocueva/shatterhand-remastered-android/releases/latest) (ejecutable único de ~9 MB, sin dependencias externas).
2. Ábrelo, pulsa **Cargar ROM (.nes)** y elige tu copia legal `.nes`.
3. Pulsa **`F11`** o **`Alt + Enter`** para pantalla completa real, y **`Esc`** o **`SELECT + START`** en tu mando Xbox/PS/8BitDo para el Menú en Caliente.

---

## ⚡ Trucos Disponibles en Caliente

Accesibles desde **Menú (`SELECT + START`) → ⚡ Trucos**:

| Truco | Efecto | Dirección RAM |
|---|---|---|
| **Energía Infinita** | Mantiene la barra de salud siempre al máximo | `0x05C5 = 0x08` |
| **Vidas Infinitas** | Bloquea el contador en 9 vidas | `0x071C = 0x09` |
| **Monedas Infinitas** | Oro máximo disponible para mejoras en plataformas | `0x05C6 / 0x05C7` |
| **Traje Robot Invencible** | Inmunidad activa durante el combate | `0x05C2 = 0x7E` |
| **Puños Máximo Poder** | Chaleco rojo y golpe al nivel máximo | `0x05C8 = 0x03` |
| **Cámara Lenta Táctica** | Reduce la velocidad de emulación al 50% | Timing Loop |
| **Modo Turbo** | Acelera la acción al 150% estilo arcade | Timing Loop |

---

## 🕹️ Controles

| Acción | Pantalla Táctil | Mando Bluetooth / USB | Teclado |
|---|---|---|---|
| **Mover** | Cruceta deslizable | D-Pad / Stick izquierdo | `Flechas` o `WASD` |
| **Puño (B)** | Botón `B` | `X` / `Cuadrado` | `Z` / `K` |
| **Salto (A)** | Botón `A` | `A` / `Cruz` | `X` / `J` |
| **Select / Start** | `SELECT` / `START` | `Select` / `Start` | `Shift` / `Enter` |
| **Menú en Caliente** | **`SELECT + START`** | **`SELECT + START`** | **`Shift + Enter`** o **`Esc`** |

---

## 🛠️ Compilación desde Código Fuente

### Requisitos
- **JDK 17+** (`javac`, `keytool`)
- **Android SDK** con `platforms/android-35` y `build-tools/35.0.0` (`aapt2`, `d8`, `zipalign`, `apksigner`)

### Compilar y firmar el APK (Windows / PowerShell)

```powershell
git clone https://github.com/laretrocueva/shatterhand-remastered-android.git
cd shatterhand-remastered-android
powershell -ExecutionPolicy Bypass -File scripts/build-apk.ps1
```

El APK alineado y firmado (v2/v3) se generará en `dist/Shatterhand-Remastered-BYOR-ES.apk`.

### Estructura del Proyecto

```text
shatterhand-remastered-android/
├── android/
│   ├── AndroidManifest.xml             # Paquete com.shatterhand.remastered.byor
│   ├── res/                            # Iconos adaptados hdpi–xxxhdpi y tema fullscreen
│   ├── src/com/shatterhand/remastered/
│   │   └── MainActivity.java           # WebView acelerado, selector .nes nativo y háptica
│   └── assets/www/
│       ├── index.html                  # Modern UI (Menú en frío y overlay en caliente)
│       ├── styles.css                  # Glassmorphism oscuro, tarjetas y shaders CRT/LCD
│       ├── app.js                      # Emulador, cargador BYOR, parche ES, trucos y mando
│       └── jsnes.min.js                # Núcleo NES (MIT)
├── docs/
│   └── banner.svg                      # Banner vectorial del repositorio
└── scripts/
    ├── gen-icon.js                     # Generador de iconos PNG del launcher
    └── build-apk.ps1                   # Pipeline completo de compilación y firma APK
```

---

## 📄 Licencia y Créditos

Distribuido bajo licencia **MIT** — consulta [LICENSE](LICENSE) para más detalles.  
Núcleo de emulación NES basado en [jsnes](https://github.com/bfirsh/jsnes) (Licencia MIT).
