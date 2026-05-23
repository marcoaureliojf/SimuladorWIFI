# Simulador de Ondas & Cobertura Wi-Fi 2D (FDTD & Ray Marching)

Este é um simulador interativo de propagação de ondas eletromagnéticas e análise de cobertura Wi-Fi em tempo real executado diretamente no navegador. O projeto mescla modelagem científica real com interfaces modernas e alta performance para demonstrar visualmente como barreiras arquitetônicas alteram o sinal de radiofrequência (RF) e geram interferências de rede.

---

## ⚡ Isenção de Responsabilidade (Disclaimer Importante)

> [!WARNING]
> **Aviso de Uso Educacional e Didático:**
> Embora este simulador utilize modelos de propagação física rigorosos (FDTD para frentes de onda, Ray Marching de atenuação no canal e modelagem de perda ITU-R P.1238/log-distância), ele foi desenvolvido para **fins puramente educacionais, de demonstração e didática**.
>
> **Este software NÃO substitui, nem valida legalmente, um relatório de Site Survey profissional ou uma auditoria de engenharia de telecomunicações.**
> Medições de RF em ambientes de produção exigem sondas de campo físico (walk tests), calibração de antenas de hardware específicas e considerações tridimensionais complexas (multi-percursos estocásticos, reflexões fora de plano e interferências industriais ativas que não podem ser previstas estaticamente em um modelo bidimensional plano).

---

## 🏢 🆕 Funcionalidades de Planta Baixa Profissional (Upgrade Recente)

Foi implementado um conjunto completo de ferramentas industriais para a importação e calibração de plantas baixas comerciais, permitindo transformar desenhos comuns de arquitetura em modelos de simulação física de alta precisão:

### 1. Sistema de Renderização HD e Upscaling (800x520)
*   **Visualização Nítida:** O canvas principal foi upscalado de `200x130` para **`800x520 pixels`** (alta definição), eliminando o aspecto serrilhado ou pixelado retro das paredes.
*   **Integridade Física:** O grid matemático FDTD e de Ray Marching continua rodando no tamanho lógico ideal de `200x130` por motivos de performance, enquanto as interações visuais e de arrasto são traduzidas em tempo real de forma bidirecional.

### 2. Calibração Métrica por 2 Pontos (Trena Virtual)
*   **Calibração Dinâmica:** Permite clicar no botão **"Calibrar por 2 Pontos"**, traçar uma linha direta no mapa cobrindo uma barreira de distância conhecida (ex: vão de porta de 0.8m, ou parede de 5m) e digitar a distância real em metros.
*   **Cálculo Automatizado:** A aplicação recalcula automaticamente o parâmetro `gridScale` físico do simulador e atualiza a barra de escala de tela e a régua do canvas instantaneamente:
    $$\text{Largura Total (gridScale)} = \frac{200 \times d_{\text{real}}}{d_{\text{pixels}}}$$

### 3. Modo Blueprint & Parser Monocromático Automático
*   **Importação Prática:** Dispensa a necessidade de redesenhar a planta em cores primárias. O simulador processa imagens monocromáticas comerciais (tons de cinza ou linhas pretas sobre branco).
*   **Lógica de Luminância RGB:** O parser interpreta as linhas escuras usando a fórmula de luminância ocular:
    $$\text{Luminância} = 0.299R + 0.587G + 0.114B$$
    *   Pixels abaixo da sensibilidade configurada (**Threshold de Sensibilidade**) são transformados instantaneamente em barreiras de obstáculos de simulação.
*   **Material e Sensibilidade:** O usuário pode configurar qual material físico as linhas detectadas representam (concreto, tijolo, madeira, vidro) e reajustar o limiar para afinar a detecção de paredes finas ou grossas.

### 4. Controle Avançado de Opacidade & Estilo
*   **Sliders Independentes:** 
    *   *Opacidade da Planta:* Modula a intensidade do desenho original da planta de arquitetura de fundo (portas, móveis, textos).
    *   *Opacidade de Obstáculos:* Altera o contraste visual das paredes sólidas da simulação.
    *   *Opacidade de Sinal:* Controla a presença do gradiente do mapa de calor de propagação das ondas.
*   **Filtro Bilinear:** Permite suavizar o mapeamento gráfico das paredes, entregando um contorno visual elegante, livre de degraus de pixel.

### 5. Área Reativa Drag-and-Drop
*   Uploader reativo que aceita arrastar e soltar arquivos de imagem (`.png`, `.jpg`, `.svg`) com miniatura de pré-visualização integrada e feedback de carregamento.

---

## 🔬 Arquitetura do Simulador e Formulação Física

O simulador implementa uma abordagem híbrida de alta tecnologia para manter simulações físico-visuais fluidas no navegador sem sobrecarregar o processador do usuário:

### 1. Motor de Ondas de Tempo Real (FDTD)
Para o efeito visual das oscilações em tempo real (`Visualização: Ondas`), o motor resolve numericamente as **Equações Diferenciais de Maxwell** para o campo elétrico transiente $E_z$ através do método **FDTD (Finite-Difference Time-Domain)** de Yee:

$$\frac{\partial E_z}{\partial t} = \frac{1}{\epsilon} \left( \frac{\partial H_y}{\partial x} - \frac{\partial H_x}{\partial y} - \sigma E_z \right)$$

*   **Refração Derivada da Permissividade:** A velocidade da onda no meio ($v$) é calculada em conformidade física elementar a partir do índice de refração óptico eletromagnético ($n$), deduzido estritamente da permissividade relativa ($\epsilon_r$) de cada obstáculo:
    $$n = \sqrt{\epsilon_r}$$
    $$v = \frac{c_{0}}{n} \quad (\text{onde } c_0 \text{ é calibrado para estabilidade numérica da grade FDTD na escala } \approx 0.52)$$
*   **Condições de Contorno de Absorção (ABC):** Para conter as reflexões espúrias nas bordas do mapa, o simulador implementa Condições de Absorção de Primeira Ordem de **Mur** emparelhadas com uma camada dissipativa de amortecimento (PML funcional), garantindo que as ondas fluam para fora sem retroespalhamento artificial.

### 2. Motor de Cobertura Estática e Ray Marching (DDA)
Quando configurado em `Visualização: Mapa de Calor` ou `Mista (Blended)`, o simulador adota o modelo matemático de **Perda de Trajeto Log-Distância (ITU-R P.1238)** acoplado a um algoritmo de **Ray Marching linearizado por DDA (Digital Differential Analyzer)** para traçado estrito de feixes ponto-a-ponto:

$$P_{\text{rx}}(d) = P_{\text{tx}}(1\text{m}) - 10 \cdot \gamma \cdot \log_{10}(d) - \sum A_{\text{wall}}$$

*   **Cálculo Preciso por Espessura do Material:** No traçado de raios, a perda cumulativa em dB ($\sum A_{\text{wall}}$) não é dada por penalidade arbitrária de pixel. O simulador recupera a espessura física real do material (ex: $20\text{ cm}$ para concreto) estruturada no banco de dados do projeto, aplicando a atenuação de perdas volumétricas.
*   **Atenuação Eletromagnética de Meio com Perdas:** A perda física por metro para cada material é função da frequência reguladora e propriedades dielétricas complexas:
    $$\alpha = \omega \sqrt{\frac{\mu \epsilon}{2} \left( \sqrt{1 + \left(\frac{\sigma}{\omega \epsilon}\right)^2} - 1 \right)} \quad \text{(Nepers/m)}$$
    Também traduzido para dB/metro, este cálculo depende da frequência exata da portadora ($\omega = 2\pi f$).

### 3. Frequências e Canais Oficiais de Wi-Fi
Em vez de aproximar as frequências das bandas de $2.4\text{ GHz}$ e $5\text{ GHz}$, o software resolve a frequência real de forma estrita de acordo com as tabelas de subcanais de espectro da ITU/IEEE:
*   **Banda de 2.4 GHz:**
    *   Canal 1: $2.412\text{ GHz}$
    *   Canal 6: $2.437\text{ GHz}$
    *   Canal 11: $2.462\text{ GHz}$
*   **Banda de 5 GHz:**
    *   Canais de 36 a 161: Mapeados linearmente de $5.180\text{ GHz}$ a $5.805\text{ GHz}$ (ex: Canal 36 = $5.180\text{ GHz}$).

---

## 🧱 Calibração Física de Materiais (Padrões de RF)

As propriedades inseridas nos cálculos matemáticos foram calibradas dentro das faixas medidas em laboratório para ondas centimétricas de Wi-Fi:

| Material | Permissividade ($\epsilon_r$) | Condutividade ($\sigma$, S/m) | Tangente de Perda ($\tan \delta$) | Espessura Nominal | Atenuação Estimada por Célula |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Ar / Espaço Livre** | $1.0$ | $0.0$ | $0.0$ | N/A | $0.0\text{ dB}$ (Apenas perdas geométricas) |
| **Madeira (MDF/Móveis)**| $3.0$ | $0.003$ | $0.012$ | $0.05\text{ m}$ | $\approx 0.8\text{ dB}$ |
| **Vidro (Janelas)** | $6.0$ | $0.0015$ | $0.008$ | $0.012\text{ m}$| $\approx 0.2\text{ dB}$ |
| **Tijolo Maciço** | $4.4$ | $0.018$ | $0.035$ | $0.12\text{ m}$ | $\approx 2.5\text{ dB}$ |
| **Concreto Armado** | $6.5$ | $0.045$ | $0.080$ | $0.20\text{ m}$ | $\approx 5.5\text{ dB}$ |

---

## 🛜 Interferência, Colisão e Compartilhamento de Espectro (SINR)

O simulador é projetado para calcular dinamicamente os conflitos de espectro se múltiplos roteadores ativos forem posicionados pelo mapa:

1.  **Potência de Transmissão Segura:** As saídas de potência são restritas a limites de mercado saudáveis, expressos em miliwatts ($mW$) e decibel-miliwatt ($dBm$), evitando potências exorbitantes perigosas:
    *   Consumo padrão oscilando tipicamente entre $25\text{ mW}$ ($14\text{ dBm}$) e $200\text{ mW}$ ($23\text{ dBm}$), em total conformidade com as restrições da ANATEL e FCC.
2.  **Mapeamento de SINR (Signal-to-Interference-plus-Noise Ratio):**
    Na célula onde o sinal principal possui potência $P_s$, o simulador vasculha interferências geradas por outros emissores ativos:
    *   **Interferência Co-canal (Co-Channel):** Se operarem no mesmo canal exato, a interferência adiciona o sinal concorrente diretamente sobre a potência de ruído térmico ($P_n \approx -95\text{ dBm}$), reduzindo o SINR do receptor.
    *   **Interferência Adjacente (Adjacent Channel):** Em redes de $2.4\text{ GHz}$, roteadores em canais próximos (ex: Canal 1 e Canal 3) causam sobreposição espectral atenuada por uma curva de máscara gaussiana (Fator de Sobreposição).
3.  **Eficiência e Vazão Útil:**
    A partir do SINR e nível absoluto do sinal recebido (RSSI), o simulador traça a eficiência espectral e estima a retransmissão de pacotes e colisões (CSMA/CA), recalculando a velocidade e o rendimento útil final aproximado da célula analisada.

---

## 🛠️ Tecnologias Utilizadas

*   **React + TypeScript** para controle de estado e componentização robusta.
*   **Vite** como empacotador veloz e servidor de desenvolvimento.
*   **Matrizes de Float32Array** e buffers estruturados de alta performance para os solver FDTD de ondas e cálculos matriciais.
*   **Tailwind CSS** para estilização visual.
*   **Lucide React** para vetorização e ícones dinâmicos.
