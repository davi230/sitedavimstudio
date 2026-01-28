// =========================================
// LÓGICA DO SLIDER (BANNER)
// =========================================
let currentSlide = 0;
const totalSlides = 5; 
const sliderTrack = document.getElementById('sliderTrack');
let autoPlayInterval;

function moveSlide(direction) {
    currentSlide += direction;
    if (currentSlide >= totalSlides) {
        currentSlide = 0;
    } else if (currentSlide < 0) {
        currentSlide = totalSlides - 1;
    }
    if (sliderTrack) {
        sliderTrack.style.transform = `translateX(-${currentSlide * 100}%)`;
    }
    resetAutoPlay();
}

function startAutoPlay() {
    autoPlayInterval = setInterval(() => { moveSlide(1); }, 5000);
}
function resetAutoPlay() {
    clearInterval(autoPlayInterval);
    startAutoPlay();
}
startAutoPlay();

// =========================================
// LÓGICA DAS ABAS
// =========================================
function openTab(tabId, btnElement) {
    const contents = document.querySelectorAll('.tab-content');
    contents.forEach(content => content.classList.remove('active'));
    const buttons = document.querySelectorAll('.nav-btn');
    buttons.forEach(btn => btn.classList.remove('active'));
    
    const selectedTab = document.getElementById(tabId);
    if(selectedTab) selectedTab.classList.add('active');
    if(btnElement) btnElement.classList.add('active');
}


// =========================================
// LÓGICA INTELIGENTE DA ABA 3 (TEMPLATES)
// =========================================

// 1. Definição dos Templates (Textos)
const templates = {
    geral: `Olá, Davim Studio. Gostaria de um orçamento.

1. O que é: [Ex: Engrenagem, Suporte, Molde]
2. Objetivo: [Ex: Usinagem CNC, Substituir peça quebrada]
3. Medidas/Detalhes: [Ex: Diâmetro 50mm, em anexo foto com régua]
4. Entrega: [Ex: Arquivo STEP para usinagem]`,

    impressao: `Olá, Davim Studio. Orçamento para Impressão 3D.

1. Peça: [Ex: Action Figure, Protótipo funcional]
2. Processo Desejado: [Ex: FDM (Filamento) ou Resina?]
3. Bico/Resolução: [Ex: Bico 0.4mm padrão ou 0.6mm rápido]
4. Finalidade: [Ex: Peça visual ou vai sofrer esforço mecânico?]
5. Entrega: [Ex: Arquivo STL reparado]`,

    render: `Olá, Davim Studio. Orçamento para Renderização.

1. Produto: [Ex: Frasco de Perfume, Máquina Industrial]
2. Referências: [Ex: Fotos do produto real ou inspirações]
3. Cenário: [Ex: Fundo branco estúdio ou ambientado?]
4. Uso da Imagem: [Ex: Catálogo impresso, Instagram, Site]
5. Entrega: [Ex: 3 Imagens PNG 4K + 1 Vídeo 360º]`
};

// 2. Função para Atualizar o Textarea
function updateTemplate(type) {
    const textarea = document.getElementById('templateArea');
    
    // Efeito visual simples de "fade"
    textarea.style.opacity = '0.5';
    
    setTimeout(() => {
        if(templates[type]) {
            textarea.value = templates[type];
        }
        textarea.style.opacity = '1';
    }, 150);
}

// 3. Listener para os Radio Buttons
document.addEventListener('DOMContentLoaded', () => {
    const radios = document.querySelectorAll('input[name="templateOption"]');
    radios.forEach(radio => {
        radio.addEventListener('change', (e) => {
            updateTemplate(e.target.value);
        });
    });
});

// 4. Função Copiar (Agora pega do Textarea)
function copyFromTextarea() {
    const textarea = document.getElementById('templateArea');
    
    // Seleciona o texto (UX visual para o usuário ver que copiou)
    textarea.select();
    textarea.setSelectionRange(0, 99999); // Mobile

    // Copia
    navigator.clipboard.writeText(textarea.value).then(() => {
        const btn = document.querySelector('.copy-btn-floating');
        const originalText = btn.innerHTML;
        
        btn.innerHTML = '<i class="ph ph-check"></i> Copiado!';
        btn.style.background = '#10B981';
        
        setTimeout(() => {
            btn.innerHTML = originalText;
            btn.style.background = '';
        }, 2000);
    }).catch(err => {
        alert("Erro ao copiar. Por favor, copie manualmente.");
    });
}