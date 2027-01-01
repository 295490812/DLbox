!ifndef BUILD_UNINSTALLER
!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"

Var DownloadDirDialog
Var DownloadDirInput
Var DownloadDirBrowseBtn
Var DownloadDir
Var SoftDenchiCheckbox
Var InstallSoftDenchi

!macro customInit
  StrCpy $DownloadDir "$PROFILE\Downloads\DLbox"
  StrCpy $InstallSoftDenchi "1"
!macroend

!macro customPageAfterChangeDir
  Page custom DownloadDirPageCreate DownloadDirPageLeave
!macroend

Function DownloadDirPageCreate
  ${If} ${Silent}
    Abort
  ${EndIf}

  ${If} $DownloadDir == ""
    StrCpy $DownloadDir "$PROFILE\Downloads\DLbox"
  ${EndIf}

  ${If} $LANGUAGE == 2052
    !insertmacro MUI_HEADER_TEXT "选择作品下载路径" "选择 DLbox 保存已下载作品与游戏文件的默认目录。"
  ${ElseIf} $LANGUAGE == 1028
    !insertmacro MUI_HEADER_TEXT "選擇作品下載路徑" "選擇 DLbox 儲存已下載作品與遊戲檔案的預設目錄。"
  ${ElseIf} $LANGUAGE == 1041
    !insertmacro MUI_HEADER_TEXT "ダウンロード先フォルダの選択" "DLbox がダウンロードした作品やゲームを保存するデフォルトフォルダを選択してください。"
  ${Else}
    !insertmacro MUI_HEADER_TEXT "Choose Download Folder" "Select the default folder where DLbox will store downloaded works and games."
  ${EndIf}

  nsDialogs::Create 1018
  Pop $DownloadDirDialog
  ${If} $DownloadDirDialog == error
    Abort
  ${EndIf}

  ${If} $LANGUAGE == 2052
    ${NSD_CreateLabel} 0 12u 100% 24u "作品下载与解压安装将默认保存到以下目录（安装后也可在设置中随时修改）："
  ${ElseIf} $LANGUAGE == 1028
    ${NSD_CreateLabel} 0 12u 100% 24u "作品下載與解壓安裝將預設儲存到以下目錄（安裝後也可在設定中隨時修改）："
  ${ElseIf} $LANGUAGE == 1041
    ${NSD_CreateLabel} 0 12u 100% 24u "ダウンロードした作品とゲームは以下のフォルダに保存されます（インストール後も設定から変更できます）："
  ${Else}
    ${NSD_CreateLabel} 0 12u 100% 24u "Downloaded works and games will be stored in this folder (you can change this later in Settings):"
  ${EndIf}
  Pop $0

  ${NSD_CreateText} 0 42u 78% 14u "$DownloadDir"
  Pop $DownloadDirInput

  ${If} $LANGUAGE == 2052
    ${NSD_CreateButton} 80% 41u 20% 16u "浏览..."
  ${ElseIf} $LANGUAGE == 1028
    ${NSD_CreateButton} 80% 41u 20% 16u "瀏覽..."
  ${ElseIf} $LANGUAGE == 1041
    ${NSD_CreateButton} 80% 41u 20% 16u "参照..."
  ${Else}
    ${NSD_CreateButton} 80% 41u 20% 16u "Browse..."
  ${EndIf}
  Pop $DownloadDirBrowseBtn
  ${NSD_OnClick} $DownloadDirBrowseBtn DownloadDirBrowseClick

  ${If} $LANGUAGE == 2052
    ${NSD_CreateCheckbox} 0 74u 100% 18u "同时安装 ソフト電池 (SoftDenchi) 运行库（运行部分 DLsite 商业游戏需要）"
  ${ElseIf} $LANGUAGE == 1028
    ${NSD_CreateCheckbox} 0 74u 100% 18u "同時安裝 ソフト電池 (SoftDenchi) 執行環境（執行部分 DLsite 商業遊戲需要）"
  ${ElseIf} $LANGUAGE == 1041
    ${NSD_CreateCheckbox} 0 74u 100% 18u "ソフト電池ランタイムを同時にインストールする（商業PCゲームの起動に必要）"
  ${Else}
    ${NSD_CreateCheckbox} 0 74u 100% 18u "Also install SoftDenchi Runtime (required by some DLsite commercial games)"
  ${EndIf}
  Pop $SoftDenchiCheckbox
  ${If} $InstallSoftDenchi == "1"
    ${NSD_Check} $SoftDenchiCheckbox
  ${EndIf}

  nsDialogs::Show
FunctionEnd

Function DownloadDirBrowseClick
  ${NSD_GetText} $DownloadDirInput $0
  ${If} $LANGUAGE == 2052
    nsDialogs::SelectFolderDialog "选择 DLbox 作品下载目录" "$0"
  ${ElseIf} $LANGUAGE == 1028
    nsDialogs::SelectFolderDialog "選擇 DLbox 作品下載目錄" "$0"
  ${ElseIf} $LANGUAGE == 1041
    nsDialogs::SelectFolderDialog "DLbox ダウンロードフォルダを選択" "$0"
  ${Else}
    nsDialogs::SelectFolderDialog "Select DLbox Download Folder" "$0"
  ${EndIf}
  Pop $1
  ${If} $1 != "error"
    ${If} $1 != ""
      StrCpy $DownloadDir "$1"
      ${NSD_SetText} $DownloadDirInput "$DownloadDir"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function DownloadDirPageLeave
  ${NSD_GetText} $DownloadDirInput $0
  ${If} $0 != ""
    StrCpy $DownloadDir "$0"
  ${EndIf}
  ${NSD_GetState} $SoftDenchiCheckbox $1
  ${If} $1 == ${BST_CHECKED}
    StrCpy $InstallSoftDenchi "1"
  ${Else}
    StrCpy $InstallSoftDenchi "0"
  ${EndIf}
FunctionEnd

!macro customInstall
  ${IfNot} ${Silent}
    ${If} $DownloadDir != ""
      CreateDirectory "$DownloadDir"
      WriteINIStr "$INSTDIR\installer-prefs.ini" "Installer" "DownloadDir" "$DownloadDir"
    ${EndIf}
    WriteINIStr "$INSTDIR\installer-prefs.ini" "Installer" "LanguageId" "$LANGUAGE"
    ${If} $InstallSoftDenchi == "1"
      IfFileExists "$INSTDIR\resources\softdenchi\sdrt5080_x64.msi" 0 +2
        ExecWait '"$SYSDIR\msiexec.exe" /i "$INSTDIR\resources\softdenchi\sdrt5080_x64.msi" /qb /norestart'
    ${EndIf}
  ${EndIf}
!macroend
!endif
