import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import type { ExcelKind, ExcelValidateResponse } from '../types/aps';
import { Badge, Button, Modal } from './ui';

interface ExcelImportModalProps {
  open: boolean;
  kind: ExcelKind;
  title: string;
  onClose: () => void;
  onImported: (msg: string) => Promise<void>;
  onError?: (msg: string) => void;
}

const MAX_FILE_BYTES = 10 * 1024 * 1024;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ExcelImportModal: React.FC<ExcelImportModalProps> = ({
  open,
  kind,
  title,
  onClose,
  onImported,
  onError,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [validating, setValidating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<ExcelValidateResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setFile(null);
      setDragging(false);
      setValidating(false);
      setImporting(false);
      setReport(null);
      setErrorMsg(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, [open, kind]);

  const runValidate = async (targetFile: File) => {
    setErrorMsg(null);
    setReport(null);

    const lower = targetFile.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
      setErrorMsg('仅支持 .xlsx 或 .xls 格式的 Excel 文件');
      return;
    }
    if (targetFile.size > MAX_FILE_BYTES) {
      setErrorMsg('文件大小超过 10MB 限制，请拆分后上传');
      return;
    }

    setFile(targetFile);
    setValidating(true);
    try {
      const res = await api.validateExcel(targetFile, kind);
      setReport(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Excel 文件校验失败';
      setErrorMsg(msg);
      onError?.(msg);
    } finally {
      setValidating(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (selected) {
      void runValidate(selected);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      void runValidate(dropped);
    }
  };

  const handleConfirmImport = async () => {
    if (!file || !report || report.valid_rows <= 0) return;
    setImporting(true);
    try {
      const res = await api.importExcel(file, kind);
      const count = res.total_imported ?? report.valid_rows;
      const skipped = res.skipped_errors ?? 0;
      const summaryMsg =
        skipped > 0
          ? `${title}完成：成功导入 ${count} 条，跳过异常 ${skipped} 条`
          : `${title}完成：共成功导入 ${count} 条记录`;
      onClose();
      await onImported(summaryMsg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Excel 导入失败';
      setErrorMsg(msg);
      onError?.(msg);
    } finally {
      setImporting(false);
    }
  };

  const flatErrors = useMemo(() => {
    if (!report) return [];
    const list: { sheet_name: string; row_no: number; field: string; message: string }[] = [];
    for (const s of report.sheets || []) {
      for (const err of s.error_details || []) {
        list.push({ sheet_name: s.sheet_name, ...err });
      }
    }
    return list;
  }, [report]);

  const flatPreview = useMemo(() => {
    if (!report) return [];
    const list: { sheet_name: string; row_no: number; key: string; summary: string }[] = [];
    for (const s of report.sheets || []) {
      for (const item of s.preview || []) {
        if (list.length < 6) {
          list.push({ sheet_name: s.sheet_name, ...item });
        }
      }
    }
    return list;
  }, [report]);

  const multiSheet = (report?.sheets?.length || 0) > 1;
  const canImport = Boolean(file && report && report.valid_rows > 0 && !validating);

  return (
    <Modal
      open={open}
      title={title}
      widthClass="w-[620px]"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" disabled={importing} onClick={onClose}>
            关闭
          </Button>
          {canImport ? (
            <Button
              variant="primary"
              loading={importing}
              onClick={handleConfirmImport}
            >
              确认导入（{report!.valid_rows} 条）
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={!file || validating || Boolean(report && report.valid_rows === 0)}
              loading={validating}
              onClick={() => file && void runValidate(file)}
            >
              {validating
                ? '正在校验...'
                : report && report.valid_rows === 0
                ? '无通过记录可导入'
                : '选择文件后校验'}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4 text-[13px]">
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls"
          className="hidden"
          onChange={handleFileChange}
        />

        {/* Instruction Copy */}
        <p className="text-[13px] leading-5 text-body">
          请先下载模板，填写前删除或覆盖第 2–4 行浅黄色示例。单次最多导入 5000
          条，上传后系统会先校验，只有通过的记录才可确认导入。
        </p>

        {/* Centered Template Download Button */}
        <div className="flex justify-center">
          <a
            href={api.templateUrl(kind)}
            className="inline-flex h-[38px] items-center gap-1.5 rounded-pill border border-hairline bg-canvas-card px-5 text-[14px] font-medium text-ink hover:bg-canvas-soft transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-primary" strokeWidth={1.5} />
            下载导入模板
          </a>
        </div>

        {/* Dashed Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => !validating && !importing && fileInputRef.current?.click()}
          className={`rounded-sm border border-dashed p-6 text-center transition-colors cursor-pointer ${
            dragging
              ? 'border-primary bg-primary-soft/50'
              : 'border-hairline bg-canvas-soft/40 hover:border-primary/50 hover:bg-canvas-soft'
          }`}
        >
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-canvas-card border border-hairline text-primary">
            <Upload className="w-4 h-4" strokeWidth={1.5} />
          </div>
          <div className="mt-3 text-[13px] text-body">
            选择 .xlsx / .xls 文件（不超过 10MB），或将文件拖拽至此处
          </div>
          <div className="mt-3 flex items-center justify-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={validating}
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
            >
              {file ? '重新选择文件' : '选择文件'}
            </Button>
          </div>
          {file && (
            <div className="mt-3 inline-flex items-center gap-1.5 rounded-pill border border-hairline bg-canvas-card px-3 py-1 text-[12px] text-ink">
              <FileSpreadsheet className="w-3.5 h-3.5 text-primary shrink-0" strokeWidth={1.5} />
              <span className="truncate max-w-[340px] font-medium">{file.name}</span>
              <span className="text-body-mid tabular-nums">({formatFileSize(file.size)})</span>
            </div>
          )}
        </div>

        {/* Error Message */}
        {errorMsg && (
          <div className="flex items-start gap-2 rounded-sm border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Validation Report */}
        {report && (
          <div className="space-y-3 pt-1">
            {/* 3 Summary Metrics */}
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-sm border border-hairline bg-canvas-soft px-3.5 py-2.5">
                <div className="text-[12px] text-body-mid">解析总数</div>
                <div className="mt-0.5 text-[22px] font-medium leading-7 text-ink tabular-nums">
                  {report.total_rows}
                </div>
              </div>
              <div className="rounded-sm border border-hairline bg-canvas-soft px-3.5 py-2.5">
                <div className="text-[12px] text-body-mid">通过校验</div>
                <div className="mt-0.5 text-[22px] font-medium leading-7 text-success tabular-nums">
                  {report.valid_rows}
                </div>
              </div>
              <div className="rounded-sm border border-hairline bg-canvas-soft px-3.5 py-2.5">
                <div className="text-[12px] text-body-mid">异常拦截</div>
                <div
                  className={`mt-0.5 text-[22px] font-medium leading-7 tabular-nums ${
                    report.error_rows > 0 ? 'text-danger' : 'text-body-mid'
                  }`}
                >
                  {report.error_rows}
                </div>
              </div>
            </div>

            {/* Missing Sheets Notice */}
            {report.missing_sheets && report.missing_sheets.length > 0 && (
              <div className="flex items-start gap-2 rounded-sm border border-warning bg-warning-soft px-3.5 py-2.5 text-[12px] text-warning">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.5} />
                <div>
                  <span className="font-medium">未找到以下工作表：</span>
                  {report.missing_sheets.join('、')}。请确认是否使用了对应的导入模板。
                </div>
              </div>
            )}

            {/* Error Details */}
            {flatErrors.length > 0 && (
              <div className="rounded-sm border border-danger/30 bg-danger-soft/40 overflow-hidden">
                <div className="flex items-center justify-between px-3.5 py-2 border-b border-danger/20 bg-danger-soft/70 text-[12px]">
                  <span className="font-medium text-danger">
                    异常明细（共 {flatErrors.length} 条，确认导入时将自动跳过）
                  </span>
                </div>
                <div className="max-h-[150px] overflow-y-auto divide-y divide-danger/15">
                  {flatErrors.map((err, idx) => (
                    <div
                      key={`${err.sheet_name}-${err.row_no}-${idx}`}
                      className="flex items-start gap-2 px-3.5 py-2 text-[12px]"
                    >
                      <span className="shrink-0 font-medium text-danger tabular-nums">
                        {multiSheet ? `${err.sheet_name} · ` : ''}第 {err.row_no} 行
                      </span>
                      <Badge variant="danger">{err.field}</Badge>
                      <span className="text-ink flex-1">{err.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Valid Preview (up to 6 rows) */}
            {flatPreview.length > 0 && (
              <div className="rounded-sm border border-hairline overflow-hidden">
                <div className="flex items-center justify-between px-3.5 py-2 border-b border-hairline bg-canvas-soft text-[12px]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                    <CheckCircle2 className="w-3.5 h-3.5 text-success" strokeWidth={1.5} />
                    通过校验预览（展示前 {flatPreview.length} 条
                    {report.valid_rows > flatPreview.length
                      ? ` / 共 ${report.valid_rows} 条`
                      : ''}
                    ）
                  </span>
                </div>
                <div className="max-h-[170px] overflow-y-auto divide-y divide-hairline">
                  {flatPreview.map((item, idx) => (
                    <div
                      key={`${item.sheet_name}-${item.row_no}-${idx}`}
                      className="flex items-center gap-2.5 px-3.5 py-2 text-[12px]"
                    >
                      <span className="shrink-0 text-body-mid tabular-nums w-[56px]">
                        第 {item.row_no} 行
                      </span>
                      <span className="shrink-0 font-medium text-primary tabular-nums">
                        {item.key}
                      </span>
                      <span className="text-body truncate flex-1" title={item.summary}>
                        {item.summary}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {report.total_rows === 0 && (!report.missing_sheets || report.missing_sheets.length === 0) && (
              <div className="rounded-sm border border-hairline bg-canvas-soft px-4 py-3 text-center text-[13px] text-body-mid">
                文件中未检测到有效数据行，请填写数据后重新上传。
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
