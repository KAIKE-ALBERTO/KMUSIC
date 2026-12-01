# KMusic

Aplicativo pessoal de música com interface web e cliente Desktop para Windows. A base publicada inclui o cliente Electron, a interface do player e o módulo Flask das salas privadas.

## KMusic Desktop 1.0.14

- Player expandido com letras, clipes e fila de reprodução. O Modo Teatro dá prioridade ao vídeo.
- Barra lateral com playlists da conta, contagem de faixas e atalhos para criar ou importar.
- Vínculo de clipe por faixa, com ajuste de tempo salvo no dispositivo.
- Salas privadas para duas contas. O convidado acompanha as ações do anfitrião.
- Integração opcional com Discord para mostrar faixa, artista e capa.
- Controles de mídia do Windows e ícone do KMusic na barra de tarefas.

Detalhes das versões e da validação em [CHANGELOG.md](CHANGELOG.md).

## Desenvolvimento no Windows

Use Node.js 22, npm, PowerShell e o .NET Framework do Windows para compilar o auxiliar nativo.

```powershell
cd desktop
npm ci
$env:KMUSIC_DESKTOP_URL = 'http://127.0.0.1:5000/'
npm start
npm run dist
```

O instalador é gerado em `installer/output`. A aplicação usa um backend KMusic compatível na URL configurada. O módulo `listening_rooms.py` é registrado na aplicação Flask existente e reutiliza sua autenticação e conexão SQLite. A configuração completa do servidor de produção e o cliente Expo não fazem parte desta publicação.

Para rodar os testes da interface a partir da raiz:

```shell
node tests/web-smoke.cjs
```

Para ativar o Discord, abra **Presença no Discord** pela bandeja do Windows e informe o Application ID do seu próprio aplicativo. A atividade é opcional. O convite de sala é enviado ao convidado pela opção **Copiar convite**.

## Recursos e limites

| Área | Como funciona |
| --- | --- |
| **Reprodução** | Fila, atalhos de mídia, retomada da sessão e player expandido. |
| **Clipes** | Vincule um vídeo do YouTube à faixa. O ajuste de tempo é salvo localmente por conta. A reprodução depende da disponibilidade da incorporação. |
| **Ouvir junto** | Duas contas entram por convite. O anfitrião controla a reprodução e o convidado acompanha faixa, pausa e posição. |
| **Discord** | Integração opcional via cliente Desktop do Discord. A atividade pode mostrar título, artista, capa e informações de duração. O botão para uma sala depende do compartilhamento explícito do convite pelo anfitrião. |
| **Windows** | Controles de mídia e ícone próprio na barra de tarefas. |

### Convidar pelo Discord

No Desktop compatível, ative **Presença no Discord** pelo ícone na bandeja e informe o Application ID da sua própria aplicação. Crie uma sala em **Ouvir junto** e habilite **Mostrar convite na atividade do Discord** para que quem vê a atividade possa abrir a página da sala. O link pode ser usado por quem o receber, e a entrada exige uma conta no KMusic. A sala aceita um convidado por vez. A apresentação visual da atividade é definida pelo Discord.

Desde a versão **1.0.10**, a atividade do Discord recebe posição e duração. A barra de tarefas do Windows mantém apenas a indicação padrão de aplicativo aberto.

## Configuração e privacidade

| Opção | Finalidade |
| --- | --- |
| `KMUSIC_DESKTOP_URL` | Origem do seu backend compatível. O padrão local é `http://127.0.0.1:5000/`. Use HTTPS para convites acessíveis pela internet. |
| `KMUSIC_UPDATE_REPO` | Repositório de consulta de versões no formato `owner/repo`. |

A integração com o Discord usa IPC local. A aplicação permite desligar a atividade na bandeja. Credenciais, cookies, arquivos de configuração privados e bancos de dados devem permanecer fora do Git. A publicação deste repositório inclui o cliente Desktop, a interface web e o módulo de salas. Um backend compatível é necessário para autenticação, catálogo, reprodução e salas.

## Próximas etapas

- Medir tempo de início de reprodução por fonte autorizada e melhorar o feedback de falhas.
- Sincronizar vínculos de clipes entre dispositivos.
- Continuar a validação dos clientes móveis e a revisão de dependências.

O projeto é de uso pessoal. A disponibilidade de áudio, clipes e letras depende das fontes e das permissões aplicáveis.
