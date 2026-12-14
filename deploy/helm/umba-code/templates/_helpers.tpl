{{/* Common names and labels. */}}
{{- define "umba-code.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "umba-code.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{- define "umba-code.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "umba-code.labels" -}}
helm.sh/chart: {{ include "umba-code.chart" . }}
{{ include "umba-code.selectorLabels" . }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/part-of: umba-code
{{- end }}

{{- define "umba-code.selectorLabels" -}}
app.kubernetes.io/name: {{ include "umba-code.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{- define "umba-code.serviceAccountName" -}}
{{- if .Values.serviceAccount.create }}
{{- default (include "umba-code.fullname" .) .Values.serviceAccount.name }}
{{- else }}
{{- default "default" .Values.serviceAccount.name }}
{{- end }}
{{- end }}

{{- define "umba-code.image" -}}
{{- if .Values.image.digest }}
{{- printf "%s@%s" .Values.image.repository .Values.image.digest }}
{{- else }}
{{- printf "%s:%s" .Values.image.repository .Values.image.tag }}
{{- end }}
{{- end }}

{{- define "umba-code.secretName" -}}
{{- if .Values.existingSecret }}
{{- .Values.existingSecret }}
{{- else }}
{{- printf "%s-server-password" (include "umba-code.fullname" .) }}
{{- end }}
{{- end }}

{{- define "umba-code.dataClaimName" -}}
{{- if .Values.persistence.data.existingClaim }}
{{- .Values.persistence.data.existingClaim }}
{{- else }}
{{- printf "%s-data" (include "umba-code.fullname" .) }}
{{- end }}
{{- end }}

{{- define "umba-code.workspaceClaimName" -}}
{{- if .Values.persistence.workspace.existingClaim }}
{{- .Values.persistence.workspace.existingClaim }}
{{- else }}
{{- printf "%s-workspace" (include "umba-code.fullname" .) }}
{{- end }}
{{- end }}

{{- define "umba-code.backupClaimName" -}}
{{- if .Values.backup.existingClaim }}
{{- .Values.backup.existingClaim }}
{{- else }}
{{- printf "%s-backup" (include "umba-code.fullname" .) }}
{{- end }}
{{- end }}
