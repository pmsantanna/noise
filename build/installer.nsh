; O que o assistente do Noise acrescenta ao modelo do electron-builder:
; boas-vindas, uma página de opções (atalho na área de trabalho, iniciar com
; o Windows) e o texto final dizendo onde o app fica.
;
; O electron-builder inclui este arquivo duas vezes, no instalador e no
; desinstalador (BUILD_UNINSTALLER), e trata aviso como erro: o que só um
; dos dois usa fica atrás do ifndef.

!define RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"

; sempre para o usuário atual: sem a pergunta "para quem" e sem administrador
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; Fecha o Noise antes de mexer nos arquivos, no lugar da checagem padrão.
;
; A padrão só conhece o Noise.exe. O leitor de músicas dele continuava vivo
; por um instante, segurava o próprio exe e a atualização falhava. E pedir
; que feche com educação não adianta: o app foi feito para continuar na
; bandeja sem janela.
!macro customCheckAppRunning
  nsExec::Exec 'taskkill /f /im "${APP_EXECUTABLE_FILENAME}"'
  Pop $R0
  nsExec::Exec 'taskkill /f /im "NoiseNowPlaying.exe"'
  Pop $R0
  Sleep 800
  ClearErrors
!macroend

!ifndef BUILD_UNINSTALLER
  Var querAtalho
  Var querIniciar
  Var caixaAtalho
  Var caixaIniciar

  ; Numa atualização as opções começam como a pessoa deixou. Lidas aqui,
  ; antes de o desinstalador da versão antiga limpar o registro. Valem
  ; também na instalação silenciosa (/S), que não mostra a página.
  !macro customInit
    StrCpy $querAtalho "1"
    ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" "DesktopShortcut"
    ${if} $0 == "0"
      StrCpy $querAtalho "0"
    ${endif}

    StrCpy $querIniciar "0"
    ReadRegStr $0 HKCU "${RUN_KEY}" "${APP_ID}"
    ${if} $0 != ""
      StrCpy $querIniciar "1"
    ${endif}
    ClearErrors
  !macroend

  !macro customWelcomePage
    !define MUI_WELCOMEPAGE_TITLE "$(boasVindasTitulo)"
    !define MUI_WELCOMEPAGE_TEXT "$(boasVindasTexto)"
    !define MUI_FINISHPAGE_TITLE "$(fimTitulo)"
    !define MUI_FINISHPAGE_TEXT "$(fimTexto)"
    !define MUI_FINISHPAGE_RUN_TEXT "$(fimAbrir)"
    !insertmacro skipPageIfUpdated
    !insertmacro MUI_PAGE_WELCOME
  !macroend

  !macro customPageAfterChangeDir
    Page custom opcoesMostrar opcoesSair

    Function opcoesMostrar
      ${if} ${isUpdated}
        Abort
      ${endif}
      !insertmacro MUI_HEADER_TEXT "$(opcoesTitulo)" "$(opcoesSubtitulo)"
      nsDialogs::Create 1018
      Pop $0

      ${NSD_CreateCheckbox} 0 4u 100% 12u "$(opcaoAtalho)"
      Pop $caixaAtalho
      ${if} $querAtalho == "1"
        ${NSD_Check} $caixaAtalho
      ${endif}

      ${NSD_CreateCheckbox} 0 24u 100% 12u "$(opcaoIniciar)"
      Pop $caixaIniciar
      ${if} $querIniciar == "1"
        ${NSD_Check} $caixaIniciar
      ${endif}

      ${NSD_CreateLabel} 0 50u 100% 24u "$(opcoesNota)"
      Pop $0
      nsDialogs::Show
    FunctionEnd

    Function opcoesSair
      ${NSD_GetState} $caixaAtalho $querAtalho
      ${NSD_GetState} $caixaIniciar $querIniciar
    FunctionEnd
  !macroend

  ; depois do addLangs, que é quando os idiomas existem
  !macro customHeader
    LangString boasVindasTitulo ${LANG_ENGLISH} "Welcome to Noise"
    LangString boasVindasTitulo ${LANG_PORTUGUESEBR} "Bem-vindo ao Noise"
    LangString boasVindasTexto ${LANG_ENGLISH} "A CD case in the corner of your screen that spins with your music and shows the lyrics in time.$\r$\n$\r$\nThis will install version ${VERSION}. No administrator rights are needed.$\r$\n$\r$\nClick Next to continue."
    LangString boasVindasTexto ${LANG_PORTUGUESEBR} "Uma case de CD no canto da tela que gira com a sua música e mostra a letra no tempo certo.$\r$\n$\r$\nEste assistente vai instalar a versão ${VERSION}. Não é preciso ser administrador.$\r$\n$\r$\nClique em Próximo para continuar."
    LangString opcoesTitulo ${LANG_ENGLISH} "Options"
    LangString opcoesTitulo ${LANG_PORTUGUESEBR} "Opções"
    LangString opcoesSubtitulo ${LANG_ENGLISH} "Choose how you want to open Noise."
    LangString opcoesSubtitulo ${LANG_PORTUGUESEBR} "Escolha como você quer abrir o Noise."
    LangString opcaoAtalho ${LANG_ENGLISH} "Create a &desktop shortcut"
    LangString opcaoAtalho ${LANG_PORTUGUESEBR} "Criar um atalho na área de &trabalho"
    LangString opcaoIniciar ${LANG_ENGLISH} "Start Noise with &Windows"
    LangString opcaoIniciar ${LANG_PORTUGUESEBR} "Iniciar o Noise com o &Windows"
    LangString opcoesNota ${LANG_ENGLISH} "Noise is always added to the Start menu."
    LangString opcoesNota ${LANG_PORTUGUESEBR} "O Noise sempre entra no menu Iniciar."
    LangString fimTitulo ${LANG_ENGLISH} "Noise is ready"
    LangString fimTitulo ${LANG_PORTUGUESEBR} "O Noise está pronto"
    LangString fimTexto ${LANG_ENGLISH} "The case shows up in the bottom-right corner of the screen.$\r$\n$\r$\nAll the options are in the Noise icon next to the clock: right-click it. If you don't see it, look behind the ^ arrow."
    LangString fimTexto ${LANG_PORTUGUESEBR} "A case aparece no canto inferior direito da tela.$\r$\n$\r$\nTodas as opções ficam no ícone do Noise, ao lado do relógio: clique nele com o botão direito. Se não o encontrar, veja atrás da seta ^."
    LangString fimAbrir ${LANG_ENGLISH} "Open Noise now"
    LangString fimAbrir ${LANG_PORTUGUESEBR} "Abrir o Noise agora"
  !macroend

  !macro customInstall
    WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" "DesktopShortcut" "$querAtalho"
    ${if} $querAtalho == "1"
      CreateShortCut "$DESKTOP\${SHORTCUT_NAME}.lnk" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
      WinShell::SetLnkAUMI "$DESKTOP\${SHORTCUT_NAME}.lnk" "${APP_ID}"
    ${else}
      Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
    ${endif}

    ; o mesmo valor que o item "Start with Windows" do tray liga e desliga
    ${if} $querIniciar == "1"
      WriteRegStr HKCU "${RUN_KEY}" "${APP_ID}" '"$appExe"'
    ${else}
      DeleteRegValue HKCU "${RUN_KEY}" "${APP_ID}"
    ${endif}
    ClearErrors
    System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
  !macroend
!endif

; numa atualização também passa por aqui; o customInstall refaz em seguida
!macro customUnInstall
  Delete "$DESKTOP\${SHORTCUT_NAME}.lnk"
  DeleteRegValue HKCU "${RUN_KEY}" "${APP_ID}"
  ClearErrors
!macroend
