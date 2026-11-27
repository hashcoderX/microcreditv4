' Launches run-scheduler.bat without flashing a console window.
Set fso = CreateObject("Scripting.FileSystemObject")
bat = fso.BuildPath(fso.GetParentFolderName(WScript.ScriptFullName), "run-scheduler.bat")
CreateObject("WScript.Shell").Run """" & bat & """", 0, False
