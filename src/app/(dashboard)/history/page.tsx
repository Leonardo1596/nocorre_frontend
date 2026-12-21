'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  CalendarDays,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Loader2,
  Pause,
  Route,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import api from '@/lib/api';
import {
  addDays,
  endOfDay,
  endOfWeek,
  format,
  parse,
  parseISO,
  startOfDay,
  startOfWeek,
} from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { DateRange } from 'react-day-picker';
import { useToast } from '@/hooks/use-toast';

type WorkSession = {
  _id: string;
  shift: string | { _id: string };
  startedAt: string;
  endedAt?: string | null;
  status?: 'ACTIVE' | 'PAUSED' | 'FINISHED';
  pauses?: Array<{ startedAt: string; endedAt?: string | null }>;
  pausedDurationMs?: number;
  grossAmount?: number;
  foodExpense?: number;
  otherExpense?: number;
  productiveKm?: number;
};

type ShiftRecord = {
  _id: string;
  startedAt: string;
  costSnapshot?: {
    fuel?: { costPerKm?: number };
    maintenance?: { totalCostPerKm?: number };
  };
};

const formatBRL = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);

const formatDuration = (milliseconds: number) => {
  const totalMinutes = Math.max(0, Math.floor(milliseconds / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (!hours) return `${minutes} min`;
  return minutes ? `${hours}h ${minutes}min` : `${hours}h`;
};

const getSessionDurationMs = (session: WorkSession) => {
  const start = new Date(session.startedAt).getTime();
  const end = session.endedAt ? new Date(session.endedAt).getTime() : Date.now();
  let pausedMs = session.pausedDurationMs || 0;
  if (session.status === 'PAUSED') {
    const openPause = session.pauses?.at(-1);
    if (openPause && !openPause.endedAt) {
      pausedMs += Date.now() - new Date(openPause.startedAt).getTime();
    }
  }
  return Math.max(0, end - start - pausedMs);
};

const getShiftId = (session: WorkSession) =>
  typeof session.shift === 'string' ? session.shift : session.shift?._id;

const getPauseDurationMs = (session: WorkSession) => {
  const recorded = session.pausedDurationMs || 0;
  if (session.status !== 'PAUSED') return recorded;
  const openPause = session.pauses?.at(-1);
  return recorded + (openPause && !openPause.endedAt
    ? Date.now() - new Date(openPause.startedAt).getTime()
    : 0);
};

function SummaryCard({
  label,
  value,
  detail,
  icon: Icon,
  accent = 'primary',
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ElementType;
  accent?: 'primary' | 'muted';
}) {
  return (
    <Card className="relative overflow-hidden rounded-2xl border border-border/70 bg-card/75 shadow-sm">
      {accent === 'primary' && <div className="pointer-events-none absolute -right-7 -top-8 h-24 w-24 rounded-full bg-primary/10 blur-2xl" />}
      <CardContent className="relative z-10 flex items-start justify-between gap-3 p-4 sm:p-5">
        <div className="min-w-0 space-y-1.5">
          <p className="text-[0.625rem] font-bold uppercase tracking-widest text-muted-foreground">{label}</p>
          <p className={`truncate font-headline text-xl font-black tabular-nums sm:text-2xl ${accent === 'primary' ? 'text-primary' : 'text-foreground'}`}>
            {value}
          </p>
          <p className="text-[0.625rem] font-medium text-muted-foreground">{detail}</p>
        </div>
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl border ${accent === 'primary' ? 'border-primary/20 bg-primary/10 text-primary' : 'border-border/60 bg-secondary/60 text-muted-foreground'}`}>
          <Icon className="h-4 w-4" />
        </span>
      </CardContent>
    </Card>
  );
}

function DetailMetric({
  label,
  value,
  icon: Icon,
  tone = 'default',
}: {
  label: string;
  value: string;
  icon: React.ElementType;
  tone?: 'default' | 'primary';
}) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-xl border border-border/50 bg-background/35 px-3 py-2.5">
      <Icon className={`h-4 w-4 shrink-0 ${tone === 'primary' ? 'text-primary' : 'text-muted-foreground'}`} />
      <div className="min-w-0">
        <p className="text-[0.5625rem] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
        <p className={`truncate text-xs font-bold tabular-nums ${tone === 'primary' ? 'text-primary' : 'text-foreground'}`}>{value}</p>
      </div>
    </div>
  );
}

export default function HistoryPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [dashboard, setDashboard] = useState<any>(null);
  const [sessions, setSessions] = useState<WorkSession[]>([]);
  const [shifts, setShifts] = useState<ShiftRecord[]>([]);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [dateRange, setDateRange] = useState<DateRange | undefined>(() => ({
    from: startOfWeek(new Date(), { weekStartsOn: 1 }),
    to: endOfWeek(new Date(), { weekStartsOn: 1 }),
  }));

  const fetchHistory = useCallback(async (start: Date, end: Date) => {
    try {
      setLoading(true);
      const timezoneOffset = new Date().getTimezoneOffset();
      const startDate = startOfDay(start).toISOString();
      const endDate = endOfDay(end).toISOString();
      const [dashboardResponse, sessionsResponse, shiftsResponse] = await Promise.all([
        api.get(`/dashboard?start=${startDate}&end=${endDate}&timezoneOffset=${timezoneOffset}`),
        api.get('/work-sessions'),
        api.get('/shifts'),
      ]);
      setDashboard(dashboardResponse.data);
      setSessions(Array.isArray(sessionsResponse.data) ? sessionsResponse.data : []);
      setShifts(Array.isArray(shiftsResponse.data) ? shiftsResponse.data : []);
    } catch (error: any) {
      console.error('Erro carregando histórico:', error);
      toast({
        variant: 'destructive',
        title: 'Não foi possível carregar o histórico',
        description: error?.response?.data?.message || 'Tente novamente em instantes.',
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (dateRange?.from && dateRange?.to) {
      void fetchHistory(dateRange.from, dateRange.to);
    }
  }, [dateRange, fetchHistory]);

  const shiftsById = useMemo(() => new Map(shifts.map((shift) => [shift._id, shift])), [shifts]);
  const daysArray = Array.isArray(dashboard?.days) ? dashboard.days : [];
  const sessionsForSelectedDay = useMemo(() => {
    if (!selectedDay?.date) return [];
    return sessions
      .filter((session) => {
        const shift = shiftsById.get(getShiftId(session));
        const sessionDate = shift?.startedAt || session.startedAt;
        return format(parseISO(sessionDate), 'yyyy-MM-dd') === selectedDay.date;
      })
      .sort((a, b) => new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime());
  }, [selectedDay, sessions, shiftsById]);

  const navigateWeek = (direction: 'prev' | 'next') => {
    if (!dateRange?.from || !dateRange?.to) return;
    const offset = direction === 'prev' ? -7 : 7;
    setDateRange({ from: addDays(dateRange.from, offset), to: addDays(dateRange.to, offset) });
  };

  const handleDeleteRequest = async () => {
    if (!selectedDay || deleting) return;
    setDeleting(true);
    try {
      const date = selectedDay.date;
      const timezoneOffset = new Date().getTimezoneOffset();
      const deletions = await Promise.allSettled([
        api.delete(`/shifts/delete-by-date/${date}?timezoneOffset=${timezoneOffset}`),
        api.delete(`/work-sessions/delete-by-date/${date}?timezoneOffset=${timezoneOffset}`),
      ]);
      const failures = deletions.filter((result) => result.status === 'rejected');
      const unexpectedFailure = failures.find((result) =>
        result.status === 'rejected' && result.reason?.response?.status !== 404
      );
      if (unexpectedFailure?.status === 'rejected') throw unexpectedFailure.reason;
      if (failures.length === deletions.length) {
        throw (failures[0] as PromiseRejectedResult).reason;
      }
      setIsDeleteDialogOpen(false);
      setIsDetailsModalOpen(false);
      setSelectedDay(null);
      if (dateRange?.from && dateRange?.to) await fetchHistory(dateRange.from, dateRange.to);
      toast({ title: 'Registro excluído', description: 'O dia foi removido do seu histórico.' });
    } catch (error: any) {
      console.error('Erro excluindo histórico:', error);
      toast({ variant: 'destructive', title: 'Erro ao excluir', description: error?.response?.data?.message || 'Não foi possível remover o registro.' });
    } finally {
      setDeleting(false);
    }
  };

  const formattedRange = dateRange?.from && dateRange?.to
    ? `${format(dateRange.from, 'dd MMM', { locale: ptBR })} – ${format(dateRange.to, 'dd MMM', { locale: ptBR })}`
    : dateRange?.from
      ? format(dateRange.from, 'dd MMM', { locale: ptBR })
      : 'Selecione o período';

  const selectedDate = selectedDay?.date
    ? parse(selectedDay.date, 'yyyy-MM-dd', new Date())
    : null;

  return (
    <>
      <main className="mx-auto w-full max-w-md space-y-5 px-4 pb-28 pt-4 animate-in fade-in duration-300 md:max-w-3xl md:space-y-6 md:px-6 md:pt-6 lg:max-w-7xl lg:px-8">
        <header className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-[0.625rem] font-bold uppercase tracking-[0.18em] text-primary">Seus registros</p>
            <h1 className="font-headline text-2xl font-black tracking-tight text-foreground sm:text-3xl">Histórico</h1>
            <p className="text-xs text-muted-foreground sm:text-sm">Consulte seus dias e abra cada sessão de trabalho.</p>
          </div>
          {daysArray.length > 0 && (
            <Badge variant="outline" className="mt-1 shrink-0 rounded-full border-primary/25 bg-primary/10 px-2.5 py-1 text-[0.625rem] font-bold text-primary">
              {daysArray.length} {daysArray.length === 1 ? 'dia' : 'dias'}
            </Badge>
          )}
        </header>

        <section aria-label="Período do histórico" className="flex items-center gap-1 rounded-2xl border border-border/70 bg-card/70 p-1 shadow-sm">
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 rounded-xl text-muted-foreground [@media(hover:hover)]:hover:bg-primary/10 [@media(hover:hover)]:hover:text-primary active:bg-primary/10 active:text-primary" onClick={() => navigateWeek('prev')} aria-label="Semana anterior">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Popover open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" className="h-9 min-w-0 flex-1 gap-2 rounded-xl text-xs font-bold text-foreground/90 [@media(hover:hover)]:hover:bg-primary/5 [@media(hover:hover)]:hover:text-primary active:bg-primary/5 sm:text-sm">
                <CalendarIcon className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate">{formattedRange}</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto rounded-2xl border-border p-0" align="center">
              <Calendar
                initialFocus
                mode="range"
                selected={dateRange}
                onSelect={(range) => {
                  setDateRange(range);
                  if (range?.from && range?.to) setIsCalendarOpen(false);
                }}
                numberOfMonths={1}
                locale={ptBR}
              />
            </PopoverContent>
          </Popover>
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0 rounded-xl text-muted-foreground [@media(hover:hover)]:hover:bg-primary/10 [@media(hover:hover)]:hover:text-primary active:bg-primary/10 active:text-primary" onClick={() => navigateWeek('next')} aria-label="Próxima semana">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </section>

        {dashboard?.summary && (
          <section aria-label="Resumo do período" className="grid grid-cols-2 gap-3 sm:gap-4">
            <SummaryCard
              label="Lucro líquido"
              value={formatBRL(dashboard.summary.netProfit)}
              detail={`Bruto ${formatBRL(dashboard.summary.grossAmount || 0)}`}
              icon={Wallet}
            />
            <SummaryCard
              label="Distância produtiva"
              value={`${Number(dashboard.summary.productiveKm || 0).toFixed(1)} km`}
              detail={`Total ${Number(dashboard.summary.totalKm || 0).toFixed(1)} km`}
              icon={Route}
              accent="muted"
            />
          </section>
        )}

        <section className="space-y-3">
          <div className="flex items-end justify-between gap-3 px-0.5">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Dias trabalhados</h2>
              <p className="mt-1 text-[0.6875rem] text-muted-foreground">Toque em um dia para ver as sessões e os valores registrados.</p>
            </div>
            {loading && <Loader2 className="mb-0.5 h-4 w-4 animate-spin text-primary" />}
          </div>

          {daysArray.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {daysArray.map((day: any) => {
                const dayDate = parse(day.date, 'yyyy-MM-dd', new Date());
                const daySessions = sessions.filter((session) => {
                  const shift = shiftsById.get(getShiftId(session));
                  const sessionDate = shift?.startedAt || session.startedAt;
                  return format(parseISO(sessionDate), 'yyyy-MM-dd') === day.date;
                });
                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => {
                      setSelectedDay(day);
                      setIsDetailsModalOpen(true);
                    }}
                    className="group w-full rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    <Card className="h-full border-border/70 bg-card/70 shadow-sm transition-all duration-200 group-hover:border-primary/35 group-hover:bg-card/95 group-active:scale-[0.995]">
                      <CardContent className="flex items-center gap-3 p-4 sm:gap-4 sm:p-5">
                        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-primary/15 bg-primary/10 text-center">
                          <div>
                            <p className="font-headline text-lg font-black leading-none text-primary">{format(dayDate, 'dd')}</p>
                            <p className="mt-0.5 text-[0.5rem] font-bold uppercase tracking-wider text-primary/80">{format(dayDate, 'MMM', { locale: ptBR })}</p>
                          </div>
                        </div>
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-sm font-bold capitalize text-foreground">{format(dayDate, 'EEEE', { locale: ptBR })}</p>
                            <Badge variant="secondary" className="rounded-md bg-secondary/75 px-1.5 py-0 text-[0.5625rem] font-semibold text-muted-foreground">
                              {daySessions.length} {daySessions.length === 1 ? 'sessão' : 'sessões'}
                            </Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.6875rem] font-medium text-muted-foreground">
                            <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5 text-primary/70" />{day.distance?.productiveHoursHuman || '0 min'}</span>
                            <span className="inline-flex items-center gap-1"><Route className="h-3.5 w-3.5 text-primary/70" />{Number(day.distance?.productiveKm || 0).toFixed(1)} km</span>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <div className="text-right">
                            <p className="font-headline text-sm font-black tabular-nums text-primary sm:text-base">{formatBRL(day.financial?.netProfit || 0)}</p>
                            <p className="text-[0.5625rem] font-bold uppercase tracking-wider text-muted-foreground">líquido</p>
                          </div>
                          <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                        </div>
                      </CardContent>
                    </Card>
                  </button>
                );
              })}
            </div>
          ) : (
            <Card className="border-dashed border-border/80 bg-card/35 shadow-none">
              <CardContent className="flex min-h-52 flex-col items-center justify-center gap-3 px-5 text-center">
                {loading ? <Loader2 className="h-8 w-8 animate-spin text-primary" /> : <CalendarDays className="h-9 w-9 text-muted-foreground/45" />}
                <div className="space-y-1">
                  <p className="text-sm font-bold text-foreground">{loading ? 'Carregando seus registros' : 'Nenhum dia neste período'}</p>
                  {!loading && <p className="max-w-xs text-xs text-muted-foreground">Escolha outra data para consultar seus turnos e sessões.</p>}
                </div>
              </CardContent>
            </Card>
          )}
        </section>
      </main>

      <Dialog open={isDetailsModalOpen} onOpenChange={setIsDetailsModalOpen}>
        <DialogContent className="max-h-[88vh] w-[calc(100vw-1.5rem)] max-w-2xl overflow-y-auto rounded-3xl border-border bg-card p-4 sm:p-6">
          {selectedDay && selectedDate && (
            <>
              <DialogHeader className="pr-7 text-left">
                <div className="mb-1 flex items-center gap-2">
                  <Badge variant="outline" className="rounded-full border-primary/25 bg-primary/10 text-[0.5625rem] font-bold uppercase tracking-wider text-primary">Detalhe do dia</Badge>
                  <span className="text-[0.625rem] text-muted-foreground">{sessionsForSelectedDay.length} {sessionsForSelectedDay.length === 1 ? 'sessão' : 'sessões'}</span>
                </div>
                <DialogTitle className="font-headline text-xl font-black capitalize tracking-tight sm:text-2xl">
                  {format(selectedDate, "EEEE, dd 'de' MMMM", { locale: ptBR })}
                </DialogTitle>
                <DialogDescription className="text-xs">Resumo do dia e detalhamento das sessões registradas.</DialogDescription>
              </DialogHeader>

              <section className="grid grid-cols-2 gap-2.5" aria-label="Resumo financeiro do dia">
                <div className="rounded-2xl border border-primary/20 bg-primary/5 p-3.5">
                  <p className="text-[0.5625rem] font-bold uppercase tracking-widest text-muted-foreground">Lucro líquido</p>
                  <p className="mt-1 font-headline text-lg font-black tabular-nums text-primary">{formatBRL(selectedDay.financial?.netProfit || 0)}</p>
                </div>
                <div className="rounded-2xl border border-border/60 bg-background/35 p-3.5">
                  <p className="text-[0.5625rem] font-bold uppercase tracking-widest text-muted-foreground">Faturamento bruto</p>
                  <p className="mt-1 font-headline text-lg font-black tabular-nums text-foreground">{formatBRL(selectedDay.financial?.grossAmount || 0)}</p>
                </div>
              </section>

              <section className="space-y-2.5">
                <div className="flex items-center justify-between px-0.5">
                  <h3 className="text-[0.625rem] font-bold uppercase tracking-widest text-muted-foreground">Sessões de trabalho</h3>
                  <span className="text-[0.5625rem] text-muted-foreground">Horários locais</span>
                </div>

                {sessionsForSelectedDay.length > 0 ? sessionsForSelectedDay.map((session, index) => {
                  const shift = shiftsById.get(getShiftId(session));
                  const costSnapshot = shift?.costSnapshot;
                  const hasVehicleCostSnapshot = Boolean(costSnapshot?.fuel || costSnapshot?.maintenance);
                  const km = Number(session.productiveKm || 0);
                  const gross = Number(session.grossAmount || 0);
                  const food = Number(session.foodExpense || 0);
                  const other = Number(session.otherExpense || 0);
                  const fuelExpense = km * Number(costSnapshot?.fuel?.costPerKm || 0);
                  const maintenanceExpense = km * Number(costSnapshot?.maintenance?.totalCostPerKm || 0);
                  const totalExpenses = fuelExpense + maintenanceExpense + food + other;
                  const sessionNet = gross - totalExpenses;
                  const durationMs = getSessionDurationMs(session);
                  const pausesMs = getPauseDurationMs(session);
                  const statusLabel = session.status === 'PAUSED' ? 'Pausada' : session.status === 'ACTIVE' ? 'Em andamento' : 'Finalizada';
                  const statusClass = session.status === 'PAUSED'
                    ? 'border-amber-500/25 bg-amber-500/10 text-amber-400'
                    : session.status === 'ACTIVE'
                      ? 'border-primary/25 bg-primary/10 text-primary'
                      : 'border-border/60 bg-secondary/60 text-muted-foreground';

                  return (
                    <Card key={session._id} className="overflow-hidden rounded-2xl border-border/65 bg-background/35 shadow-none">
                      <CardContent className="space-y-3.5 p-3.5 sm:p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-secondary/70 text-muted-foreground">
                              <span className="text-[0.625rem] font-black tabular-nums">{String(index + 1).padStart(2, '0')}</span>
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-foreground">Sessão {index + 1}</p>
                              <p className="text-[0.625rem] tabular-nums text-muted-foreground">
                                {format(parseISO(session.startedAt), 'HH:mm')}
                                {' – '}
                                {session.endedAt ? format(parseISO(session.endedAt), 'HH:mm') : 'agora'}
                              </p>
                            </div>
                          </div>
                          <Badge variant="outline" className={`shrink-0 rounded-full px-2 py-0.5 text-[0.5625rem] font-bold ${statusClass}`}>{statusLabel}</Badge>
                        </div>

                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <DetailMetric label="Tempo ativo" value={formatDuration(durationMs)} icon={Clock3} />
                          <DetailMetric label="Pausas" value={formatDuration(pausesMs)} icon={Pause} />
                          <DetailMetric label="Distância" value={`${km.toFixed(1)} km`} icon={Route} />
                          <DetailMetric label="Faturamento" value={formatBRL(gross)} icon={TrendingUp} tone="primary" />
                        </div>

                        <div className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-xl border border-border/45 bg-card/40 px-3 py-1.5 sm:grid-cols-3">
                          <p className="py-1 text-[0.625rem] text-muted-foreground">Combustível <span className="float-right font-semibold tabular-nums text-foreground">{hasVehicleCostSnapshot ? formatBRL(fuelExpense) : '—'}</span></p>
                          <p className="py-1 text-[0.625rem] text-muted-foreground">Manutenção <span className="float-right font-semibold tabular-nums text-foreground">{hasVehicleCostSnapshot ? formatBRL(maintenanceExpense) : '—'}</span></p>
                          <p className="py-1 text-[0.625rem] text-muted-foreground">Alimentação <span className="float-right font-semibold tabular-nums text-foreground">{formatBRL(food)}</span></p>
                          <p className="py-1 text-[0.625rem] text-muted-foreground">Outros <span className="float-right font-semibold tabular-nums text-foreground">{formatBRL(other)}</span></p>
                          <p className="py-1 text-[0.625rem] text-muted-foreground">Despesas registradas <span className="float-right font-semibold tabular-nums text-foreground">{hasVehicleCostSnapshot ? formatBRL(totalExpenses) : formatBRL(food + other)}</span></p>
                          <p className="py-1 text-[0.625rem] font-bold text-foreground">Lucro líquido <span className="float-right tabular-nums text-primary">{hasVehicleCostSnapshot ? formatBRL(sessionNet) : '—'}</span></p>
                        </div>
                        {!hasVehicleCostSnapshot && (
                          <p className="px-0.5 text-[0.5625rem] leading-relaxed text-muted-foreground">
                            Custos do veículo e lucro desta sessão não estão disponíveis para este turno.
                          </p>
                        )}
                        {session.pauses && session.pauses.length > 0 && (
                          <div className="space-y-1 border-t border-border/45 pt-2">
                            <p className="text-[0.5625rem] font-bold uppercase tracking-wider text-muted-foreground">Intervalos</p>
                            <div className="flex flex-wrap gap-1.5">
                              {session.pauses.map((pause, pauseIndex) => (
                                <Badge key={`${session._id}-pause-${pauseIndex}`} variant="secondary" className="rounded-md bg-secondary/70 px-2 py-0.5 text-[0.5625rem] font-medium text-muted-foreground">
                                  {format(parseISO(pause.startedAt), 'HH:mm')} – {pause.endedAt ? format(parseISO(pause.endedAt), 'HH:mm') : 'em pausa'}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  );
                }) : (
                  <div className="rounded-2xl border border-dashed border-border/70 bg-background/25 px-4 py-8 text-center">
                    <Clock3 className="mx-auto h-6 w-6 text-muted-foreground/50" />
                    <p className="mt-2 text-xs font-semibold text-foreground">Sem sessões detalhadas</p>
                    <p className="mt-1 text-[0.625rem] text-muted-foreground">Os totais do dia estão disponíveis, mas as sessões individuais não foram encontradas.</p>
                  </div>
                )}
              </section>

              <DialogFooter className="pt-1">
                <Button
                  variant="outline"
                  onClick={() => setIsDeleteDialogOpen(true)}
                  className="h-10 w-full gap-2 rounded-xl border-destructive/25 text-xs font-semibold text-destructive hover:bg-destructive/10 hover:text-destructive sm:w-auto"
                >
                  <Trash2 className="h-4 w-4" /> Excluir este dia
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir este dia?</AlertDialogTitle>
            <AlertDialogDescription>
              O turno e as sessões deste dia serão removidos permanentemente do histórico.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteRequest} disabled={deleting} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
