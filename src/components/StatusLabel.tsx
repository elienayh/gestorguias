import { AlertTriangle, CheckCircle2, Clock, FileEdit, Send } from 'lucide-react';
import { STATUS_LABEL, type GuiaStatus } from '../types';

export function StatusLabel({ status }: { status: GuiaStatus }) {
  switch (status) {
    case 'APROVADA':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          {STATUS_LABEL[status]}
        </span>
      );
    case 'AGUARDANDO_TAXACAO':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 whitespace-nowrap">
          <Send className="w-3.5 h-3.5 shrink-0" />
          {STATUS_LABEL[status]}
        </span>
      );
    case 'AGUARDANDO_ASSINATURA':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" />
          {STATUS_LABEL[status]}
        </span>
      );
    case 'REPROVADA':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          {STATUS_LABEL[status]}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 whitespace-nowrap">
          <FileEdit className="w-3.5 h-3.5 shrink-0" />
          {STATUS_LABEL[status] || status}
        </span>
      );
  }
}
