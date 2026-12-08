# 3MF Lab

**Inspetor 3MF & Conversor STL Web** — 100% client-side (HTML, CSS e JavaScript puros, sem etapa de build), com visual inspirado nas antigas workstations **OSF/Motif & Silicon Graphics (SGI)**.

🔗 **Acesse online (GitHub Pages):** https://sandrobenigno.github.io/3MF_Lab/  
📦 **Repositório:** https://github.com/sandrobenigno/3MF_Lab

---

## Principais Recursos

- **Visualizador WebGL (Three.js)**:
  - Seleção bidirecional por raycasting (clique no 3D ou na lista lateral).
  - Modos de visualização: **Original** (com suporte real a modelos multicor), **Sólido**, **Wireframe** e **Raio-X**.
  - Presets de câmera (**Iso**, **Topo**, **Frente**, **Direita**, **Enquadrar**) e grade da mesa de impressão.
- **Suporte Multicor Real (Bambu Studio / OrcaSlicer / PrusaSlicer / Anycubic Slicer Next)**:
  - Preserva `<basematerials>` e `<colorgroup>` padrão do 3MF.
  - Decodifica pintura por triângulo (`paint_color` / `mmu_segmentation`, incluindo múltiplos slots AMS e triângulos subdivididos) e atribuições por extrusora (`Metadata/model_settings.config`).
- **Inspetor de Metadados em Árvore (Lateral Esquerda Recolhível)**:
  - Extrai metadados core do 3MF, resumo de impressão (tempo estimado, peso, camadas, bico), paleta de filamentos/AMS, placas (*plates*), parâmetros proprietários do slicer organizados por categoria e lista de arquivos internos do pacote.
  - Busca com auto-expansão e exportação da árvore completa em **JSON** e **XML**.
- **Extração & Exportação STL na Íntegra**:
  - Lista lateral de objetos com renomeação individual, filtro, visibilidade, foco de câmera, download individual `.stl` e empacotamento em `.zip` via `fflate` (**STL Binário** ou **ASCII**), preservando coordenadas, escala (`mm`) e orientação originais.
- **Detecção de Montagens & Merge para `.3MF` Pintado**:
  - Identifica automaticamente montagens multi-componentes (`MONTAGEM (N)`) e permite mesclá-las em um único objeto leve dentro de um novo `.3mf`, mantendo integralmente a pintura `paint_color` e as configurações de filamento para facilitar clonagem no slicer.
- **Interface Bilíngue**: **PT-BR** (padrão) e **EN** em tempo real.
- **Processamento 100% Local**: nenhum arquivo é enviado para servidores externos; funciona também offline com dependências em `vendor/`.

---

## Como Rodar Localmente

Como o projeto utiliza ES Modules (`importmap`), sirva a pasta raiz com qualquer servidor HTTP estático:

```bash
# Exemplo com Python
python -m http.server 4173

# Ou com Node
npx serve .
```

Depois acesse `http://localhost:4173` no navegador.

## Testes Automatizados

```bash
npm test
# ou
node --test tests/converter.test.mjs
```

---

**By EvilPlaymobil (Sandro Benigno)**
