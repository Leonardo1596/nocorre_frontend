"use client"

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { App } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DualThresholdSlider } from '@/components/ui/dual-threshold-slider';
import { CurrencyInput } from '@/components/ui/currency-input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { 
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { 
  LogOut, 
  Car, 
  Bike,
  Fuel, 
  Wrench, 
  Moon, 
  Sun, 
  Monitor, 
  Loader2, 
  Plus,
  Trash2,
  RotateCcw,
  CircleDollarSign,
  Gauge,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Layers,
  Sliders,
  ShieldCheck,
  Star,
  Clock,
  Compass,
  Zap,
  Smartphone
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';
import api from '@/lib/api';
import { NativeGps } from '@/lib/gps';

export type VehicleType = 'MOTORCYCLE' | 'CAR';
export type SettingsSection = 'costs' | 'overlay' | 'account';

export interface MaintenanceItem {
  _id?: string;
  id?: string;
  key?: string;
  name: string;
  price: number;
  lifespanKm: number;
  isDefault?: boolean;
  isActive: boolean;
  costPerKm?: number;
}

export interface FuelSettings {
  fuelPrice: number;
  kmPerLiter: number;
}

export interface CostSnapshot {
  totalCostPerKm?: number;
  fuelCostPerKm?: number;
  itemsCostPerKm?: number;
}

export default function SettingsPage() {
  const { logout, user } = useAuth();
  const { toast } = useToast();
  const { theme, setTheme } = useTheme();

  // Seção ativa
  const [activeSection, setActiveSection] = useState<SettingsSection>('costs');

  // Estados de carregamento
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [updatingVehicleType, setUpdatingVehicleType] = useState(false);
  const [resettingTemplate, setResettingTemplate] = useState(false);

  // Estados principais da seção Veículo & Custos
  const [vehicleType, setVehicleType] = useState<VehicleType>('MOTORCYCLE');
  const [fuel, setFuel] = useState<FuelSettings>({ fuelPrice: 5.80, kmPerLiter: 35 });
  const [items, setItems] = useState<MaintenanceItem[]>([]);
  const [snapshot, setSnapshot] = useState<CostSnapshot | null>(null);

  // Estados da seção Overlay (Ativação e futuro Rating)
  const [overlayEnabled, setOverlayEnabled] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('nocorre_overlay_enabled');
      return saved !== null ? saved === 'true' : true;
    }
    return true;
  });
  const [isAndroid, setIsAndroid] = useState(false);
  const [overlayPermissionGranted, setOverlayPermissionGranted] = useState<boolean | null>(null);
  const [accessibilityServiceEnabled, setAccessibilityServiceEnabled] = useState<boolean | null>(null);
  const [refreshingOverlayPermissions, setRefreshingOverlayPermissions] = useState(false);
  const [permissionAction, setPermissionAction] = useState<'overlay' | 'accessibility' | null>(null);
  const minRating = 4.85;
  const [pricePerKmThresholds, setPricePerKmThresholds] = useState<[number, number]>(() => {
    if (typeof window === 'undefined') return [1.98, 2.20];
    const oldGreen = Number(localStorage.getItem('nocorre_min_price_per_km'));
    const redRaw = localStorage.getItem('nocorre_red_price_per_km');
    const red = redRaw === null ? Number.NaN : Number(redRaw);
    const green = Number(localStorage.getItem('nocorre_green_price_per_km'));
    const greenValue = Number.isFinite(green) && green > 0 ? green : Number.isFinite(oldGreen) && oldGreen > 0 ? oldGreen : 2.20;
    return [Number.isFinite(red) && red >= 0 ? red : Math.max(0, greenValue * 0.9), greenValue];
  });
  const [hourlyRateThresholds, setHourlyRateThresholds] = useState<[number, number]>(() => {
    if (typeof window === 'undefined') return [36, 40];
    const oldGreen = Number(localStorage.getItem('nocorre_min_hourly_rate'));
    const redRaw = localStorage.getItem('nocorre_red_hourly_rate');
    const red = redRaw === null ? Number.NaN : Number(redRaw);
    const green = Number(localStorage.getItem('nocorre_green_hourly_rate'));
    const greenValue = Number.isFinite(green) && green > 0 ? green : Number.isFinite(oldGreen) && oldGreen > 0 ? oldGreen : 40;
    return [Number.isFinite(red) && red >= 0 ? red : Math.max(0, greenValue * 0.9), greenValue];
  });

  // Diálogo para Adicionar Novo Item de Manutenção
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newItemName, setNewItemName] = useState('');
  const [newItemPrice, setNewItemPrice] = useState(0);
  const [newItemKm, setNewItemKm] = useState(10000);
  const [addingItem, setAddingItem] = useState(false);
  const [deletingItemId, setDeletingItemId] = useState<string | null>(null);

  // Diálogo de confirmação para Reset de Template
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [pendingVehicleType, setPendingVehicleType] = useState<VehicleType | null>(null);
  const [isDeleteAccountDialogOpen, setIsDeleteAccountDialogOpen] = useState(false);
  const [deleteAccountPassword, setDeleteAccountPassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  // Sincroniza com NativeGps (Android Overlay)
  const syncToNative = useCallback((costPerKm: number) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('nocorre_token') || undefined : undefined;
    NativeGps.setCostPerKm({ costPerKm, token }).catch((err) => {
      console.warn('Erro sincronizando custo no overlay nativo:', err);
    });
  }, []);

  // Busca configurações da API: GET /vehicle-settings e GET /maintenance-settings
  const fetchSettings = useCallback(async () => {
    try {
      setLoading(true);

      // 1. Ler o tipo de veículo do usuário via GET /vehicle-settings
      let userVehicle: VehicleType = 'MOTORCYCLE';
      try {
        const vehicleRes = await api.get('/vehicle-settings');
        if (vehicleRes.data?.vehicleType) {
          userVehicle = vehicleRes.data.vehicleType === 'CAR' ? 'CAR' : 'MOTORCYCLE';
          setVehicleType(userVehicle);
        }
      } catch (vehicleErr) {
        console.warn('Erro ao consultar GET /vehicle-settings:', vehicleErr);
      }

      // 2. Ler dados de combustível e itens de manutenção via GET /maintenance-settings
      const res = await api.get('/maintenance-settings');
      if (res.data) {
        const data = res.data;

        // Combustível
        const loadedFuel: FuelSettings = {
          fuelPrice: Number(data.fuel?.fuelPrice || 0) || (userVehicle === 'MOTORCYCLE' ? 5.80 : 5.80),
          kmPerLiter: Number(data.fuel?.kmPerLiter || 0) || (userVehicle === 'MOTORCYCLE' ? 35 : 11),
        };
        setFuel(loadedFuel);

        // Itens de Manutenção (array de manutenção retornado pelo backend)
        let loadedItems: MaintenanceItem[] = [];
        if (Array.isArray(data.maintenance) && data.maintenance.length > 0) {
          loadedItems = data.maintenance.map((it: any) => ({
            _id: it._id,
            key: it.key || it.name?.toLowerCase().replace(/[\s/]+/g, '_'),
            name: it.name || 'Item de Manutenção',
            price: Number(it.price || 0),
            lifespanKm: Number(it.lifespanKm || 0),
            isDefault: it.isDefault !== false,
            isActive: it.isActive !== false,
            costPerKm: it.lifespanKm > 0 ? Number(it.price || 0) / Number(it.lifespanKm) : 0,
          }));
        } else if (Array.isArray(data.items) && data.items.length > 0) {
          loadedItems = data.items.map((it: any) => ({
            _id: it._id || it.id,
            key: it.key || it.name?.toLowerCase().replace(/[\s/]+/g, '_'),
            name: it.name || 'Item de Manutenção',
            price: Number(it.price || 0),
            lifespanKm: Number(it.lifespanKm || 1),
            isActive: it.isActive !== false,
            costPerKm: it.costPerKm != null ? Number(it.costPerKm) : undefined,
          }));
        } else if (data.maintenance && typeof data.maintenance === 'object') {
          // Retrocompatibilidade para contas legadas com objeto aninhado
          if (data.maintenance.oil) {
            loadedItems.push({
              key: 'oil',
              name: 'Óleo',
              price: Number(data.maintenance.oil.price || 0),
              lifespanKm: Number(data.maintenance.oil.lifespanKm || 3000),
              isActive: true,
            });
          }
          if (data.maintenance.frontTire) {
            loadedItems.push({
              key: 'frontTire',
              name: 'Pneu dianteiro',
              price: Number(data.maintenance.frontTire.price || 0),
              lifespanKm: Number(data.maintenance.frontTire.lifespanKm || 25000),
              isActive: true,
            });
          }
          if (data.maintenance.rearTire) {
            loadedItems.push({
              key: 'rearTire',
              name: 'Pneu traseiro',
              price: Number(data.maintenance.rearTire.price || 0),
              lifespanKm: Number(data.maintenance.rearTire.lifespanKm || 18000),
              isActive: true,
            });
          }
          if (data.maintenance.chain) {
            loadedItems.push({
              key: 'chain',
              name: 'Kit de transmissão',
              price: Number(data.maintenance.chain.price || 0),
              lifespanKm: Number(data.maintenance.chain.lifespanKm || 20000),
              isActive: true,
            });
          }
        }

        setItems(loadedItems);
        if (data.snapshot) {
          setSnapshot(data.snapshot);
        }

        // Calcula e sincroniza o custo no overlay
        const fuelCost = loadedFuel.kmPerLiter > 0 ? (loadedFuel.fuelPrice / loadedFuel.kmPerLiter) : 0;
        const itemsCost = loadedItems
          .filter(i => i.isActive)
          .reduce((acc, it) => acc + (it.lifespanKm > 0 ? it.price / it.lifespanKm : 0), 0);
        const total = fuelCost + itemsCost;
        syncToNative(total);
      }
    } catch (err) {
      console.error('Erro ao buscar maintenance-settings:', err);
      toast({
        variant: 'destructive',
        title: 'Erro ao carregar',
        description: 'Não foi possível carregar as configurações de manutenção.',
      });
    } finally {
      setLoading(false);
    }
  }, [syncToNative, toast]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const refreshOverlayPermissions = useCallback(async () => {
    const android = Capacitor.getPlatform() === 'android';
    setIsAndroid(android);

    if (!android) {
      setOverlayPermissionGranted(null);
      setAccessibilityServiceEnabled(null);
      setRefreshingOverlayPermissions(false);
      return;
    }

    setRefreshingOverlayPermissions(true);
    try {
      const [overlayPermission, accessibilityService] = await Promise.all([
        NativeGps.canDrawOverlays(),
        NativeGps.isAccessibilityServiceEnabled(),
      ]);
      setOverlayPermissionGranted(overlayPermission.granted);
      setAccessibilityServiceEnabled(accessibilityService.enabled);
    } catch (error) {
      console.error('Erro consultando permissões do overlay:', error);
      setOverlayPermissionGranted(null);
      setAccessibilityServiceEnabled(null);
    } finally {
      setRefreshingOverlayPermissions(false);
    }
  }, []);

  useEffect(() => {
    void refreshOverlayPermissions();

    let listener: PluginListenerHandle | undefined;
    let cancelled = false;
    App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void refreshOverlayPermissions();
    }).then((handle) => {
      if (cancelled) void handle.remove();
      else listener = handle;
    }).catch((error) => {
      console.warn('Não foi possível observar o retorno das configurações:', error);
    });

    const handleWindowFocus = () => void refreshOverlayPermissions();
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      cancelled = true;
      void listener?.remove();
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [refreshOverlayPermissions]);

  useEffect(() => {
    NativeGps.setUberOverlayEnabled({ enabled: overlayEnabled }).catch((error) => {
      console.warn('Não foi possível sincronizar a preferência de overlay:', error);
    });
  }, [overlayEnabled]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('nocorre_red_price_per_km', String(pricePerKmThresholds[0]));
      localStorage.setItem('nocorre_green_price_per_km', String(pricePerKmThresholds[1]));
      localStorage.setItem('nocorre_red_hourly_rate', String(hourlyRateThresholds[0]));
      localStorage.setItem('nocorre_green_hourly_rate', String(hourlyRateThresholds[1]));
    }
    NativeGps.setRideOfferCriteria({
      redPricePerKm: pricePerKmThresholds[0],
      greenPricePerKm: pricePerKmThresholds[1],
      redHourlyRate: hourlyRateThresholds[0],
      greenHourlyRate: hourlyRateThresholds[1],
    }).catch((error) => {
      console.warn('Não foi possível sincronizar os critérios de oferta:', error);
    });
  }, [pricePerKmThresholds, hourlyRateThresholds]);

  // Cálculos locais em tempo real
  const fuelCostPerKm = useMemo(() => {
    return fuel.kmPerLiter > 0 ? (fuel.fuelPrice / fuel.kmPerLiter) : 0;
  }, [fuel.fuelPrice, fuel.kmPerLiter]);

  const itemsCostPerKm = useMemo(() => {
    return items
      .filter(i => i.isActive)
      .reduce((sum, item) => {
        const cost = item.lifespanKm > 0 ? (item.price / item.lifespanKm) : 0;
        return sum + cost;
      }, 0);
  }, [items]);

  const totalCalculatedCostPerKm = useMemo(() => {
    return fuelCostPerKm + itemsCostPerKm;
  }, [fuelCostPerKm, itemsCostPerKm]);

  // Atualizar campo de um item na lista local
  const handleItemFieldChange = (index: number, field: keyof MaintenanceItem, value: any) => {
    setItems(prev => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  // Alternar isActive de um item
  const handleToggleItemActive = (index: number) => {
    handleItemFieldChange(index, 'isActive', !items[index].isActive);
  };

  // Remover item via DELETE /maintenance-settings/items/:id (router.delete("/items/:id", deleteMaintenanceItem))
  const handleDeleteItem = async (index: number) => {
    const item = items[index];
    const itemId = item._id || item.id;

    if (!itemId) {
      setItems(prev => prev.filter((_, i) => i !== index));
      toast({ 
        title: 'Item removido', 
        description: `O item "${item.name}" foi removido da lista.` 
      });
      return;
    }

    setDeletingItemId(itemId);
    try {
      await api.delete(`/maintenance-settings/items/${itemId}`);
      setItems(prev => prev.filter((_, i) => i !== index));
      toast({ 
        title: 'Item removido!', 
        description: `O item "${item.name}" foi excluído com sucesso.` 
      });
    } catch (err: any) {
      console.error('Erro ao excluir item:', err);
      toast({
        variant: 'destructive',
        title: 'Erro ao remover item',
        description: err.response?.data?.message || 'Não foi possível excluir o item no servidor.',
      });
    } finally {
      setDeletingItemId(null);
    }
  };

  // Adicionar novo item via POST /maintenance-settings/items (router.post("/items", addMaintenanceItem))
  const handleAddNewItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemName.trim()) {
      toast({ variant: 'destructive', title: 'Nome obrigatório', description: 'Informe o nome do item de manutenção.' });
      return;
    }
    if (newItemKm <= 0) {
      toast({ variant: 'destructive', title: 'Durabilidade inválida', description: 'A durabilidade deve ser maior que 0 km.' });
      return;
    }

    setAddingItem(true);
    const payload = {
      name: newItemName.trim(),
      price: Number(newItemPrice),
      lifespanKm: Number(newItemKm),
    };

    try {
      const res = await api.post('/maintenance-settings/items', payload);
      const createdItem = res.data?.item || res.data;

      const newItem: MaintenanceItem = {
        _id: createdItem._id,
        key: createdItem.key || payload.name.toLowerCase().replace(/[\s/]+/g, '_'),
        name: createdItem.name || payload.name,
        price: Number(createdItem.price ?? payload.price),
        lifespanKm: Number(createdItem.lifespanKm ?? payload.lifespanKm),
        isDefault: !!createdItem.isDefault,
        isActive: true,
        costPerKm: (createdItem.price ?? payload.price) / (createdItem.lifespanKm ?? payload.lifespanKm),
      };

      setItems(prev => [...prev, newItem]);
      setIsAddModalOpen(false);
      setNewItemName('');
      setNewItemPrice(0);
      setNewItemKm(10000);
      toast({ 
        title: 'Item adicionado!', 
        description: `O item "${newItem.name}" foi salvo com sucesso.` 
      });
    } catch (err: any) {
      console.error('Erro ao adicionar item:', err);
      toast({
        variant: 'destructive',
        title: 'Erro ao adicionar item',
        description: err.response?.data?.message || 'Não foi possível cadastrar o item no servidor.',
      });
    } finally {
      setAddingItem(false);
    }
  };

  // Atualiza o tipo de veículo usando PUT /vehicle-settings
  const handleUpdateVehicleType = async (newType: VehicleType) => {
    if (newType === vehicleType && !updatingVehicleType) return;
    setUpdatingVehicleType(true);
    try {
      const res = await api.put('/vehicle-settings', { vehicleType: newType });
      const updatedType: VehicleType = (res.data?.vehicleType === 'CAR' || newType === 'CAR') ? 'CAR' : 'MOTORCYCLE';
      setVehicleType(updatedType);
      toast({
        title: 'Veículo atualizado!',
        description: `Tipo de veículo alterado para ${updatedType === 'MOTORCYCLE' ? 'Moto' : 'Carro'}.`,
      });
    } catch (err: any) {
      console.error('Erro ao atualizar /vehicle-settings:', err);
      toast({
        variant: 'destructive',
        title: 'Erro ao atualizar veículo',
        description: err.response?.data?.message || 'Não foi possível alterar o tipo de veículo.',
      });
    } finally {
      setUpdatingVehicleType(false);
    }
  };

  // Resetar para o template padrão (Moto ou Carro)
  const handleConfirmResetTemplate = async (targetType: VehicleType) => {
    setResettingTemplate(true);
    setIsResetConfirmOpen(false);
    try {
      const res = await api.post('/maintenance-settings/reset-template', { vehicleType: targetType });
      if (res.data) {
        setVehicleType(targetType);
        if (res.data.fuel) {
          setFuel({
            fuelPrice: Number(res.data.fuel.fuelPrice || 5.80),
            kmPerLiter: Number(res.data.fuel.kmPerLiter || (targetType === 'MOTORCYCLE' ? 35 : 11)),
          });
        }
        if (Array.isArray(res.data.maintenance)) {
          setItems(res.data.maintenance.map((it: any) => ({
            _id: it._id,
            key: it.key,
            name: it.name,
            price: Number(it.price || 0),
            lifespanKm: Number(it.lifespanKm || 1),
            isDefault: it.isDefault !== false,
            isActive: it.isActive !== false,
            costPerKm: it.lifespanKm > 0 ? Number(it.price || 0) / Number(it.lifespanKm) : 0,
          })));
        }
      } else {
        // Fallback local com os valores padrão descritos no backend
        setVehicleType(targetType);
        if (targetType === 'MOTORCYCLE') {
          setFuel({ fuelPrice: 6.64, kmPerLiter: 30 });
          setItems([
            { key: 'oil', name: 'Óleo', price: 32, lifespanKm: 2000, isDefault: true, isActive: true },
            { key: 'frontTire', name: 'Pneu dianteiro', price: 80, lifespanKm: 30000, isDefault: true, isActive: true },
            { key: 'rearTire', name: 'Pneu traseiro', price: 96, lifespanKm: 15000, isDefault: true, isActive: true },
            { key: 'chain', name: 'Kit de transmissão', price: 50, lifespanKm: 10000, isDefault: true, isActive: true },
          ]);
        } else {
          setFuel({ fuelPrice: 5.80, kmPerLiter: 11 });
          setItems([
            { key: 'oil_filter', name: 'Troca de óleo e filtros', price: 250, lifespanKm: 10000, isDefault: true, isActive: true },
            { key: 'tires_set', name: 'Jogo de 4 pneus', price: 1600, lifespanKm: 45000, isDefault: true, isActive: true },
            { key: 'brakes', name: 'Pastilhas de freio', price: 260, lifespanKm: 30000, isDefault: true, isActive: true },
            { key: 'alignment', name: 'Alinhamento e balanceamento', price: 120, lifespanKm: 10000, isDefault: true, isActive: true },
          ]);
        }
      }

      toast({
        title: 'Template aplicado!',
        description: `Itens resetados para o modelo padrão de ${targetType === 'MOTORCYCLE' ? 'Moto' : 'Carro'}.`,
      });
    } catch (err) {
      console.error('Erro ao resetar template:', err);
      toast({
        variant: 'destructive',
        title: 'Erro ao resetar template',
        description: 'Não foi possível carregar o template padrão.',
      });
    } finally {
      setResettingTemplate(false);
    }
  };

  // Salvar valores de combustível e manutenção usando PUT /maintenance-settings/update
  const handleSaveCosts = async () => {
    setSaving(true);
    try {
      const payload = {
        fuel: {
          fuelPrice: Number(fuel.fuelPrice),
          kmPerLiter: Number(fuel.kmPerLiter),
        },
        maintenance: items
          .filter(it => it.isActive)
          .map(it => ({
            key: it.key || it.name.toLowerCase().replace(/[\s/]+/g, '_'),
            name: it.name,
            price: Number(it.price || 0),
            lifespanKm: Number(it.lifespanKm || 0),
          })),
      };

      await api.put('/maintenance-settings/update', payload);

      // Sincroniza o custo operacional total calculado com o serviço do Android
      syncToNative(totalCalculatedCostPerKm);

      toast({
        title: 'Configurações salvas!',
        description: `Custo operacional atualizado: R$ ${totalCalculatedCostPerKm.toFixed(2)}/km. Overlay sincronizado.`,
      });
    } catch (err) {
      console.error('Erro salvando configurações em /maintenance-settings/update:', err);
      toast({
        variant: 'destructive',
        title: 'Erro ao salvar',
        description: 'Ocorreu um problema ao salvar as configurações no servidor.',
      });
    } finally {
      setSaving(false);
    }
  };

  const openOverlayPermissionSettings = async () => {
    if (!isAndroid) {
      toast({ title: 'Disponível somente no Android' });
      return;
    }

    setPermissionAction('overlay');
    try {
      const current = await NativeGps.canDrawOverlays();
      setOverlayPermissionGranted(current.granted);
      if (!current.granted) {
        await NativeGps.requestOverlayPermission();
      } else {
        await NativeGps.openOverlaySettings();
      }
    } catch (error) {
      console.error('Erro abrindo permissão de sobreposição:', error);
      toast({ variant: 'destructive', title: 'Não foi possível abrir a permissão de sobreposição' });
    } finally {
      setPermissionAction(null);
    }
  };

  const openAccessibilitySettings = async () => {
    if (!isAndroid) {
      toast({ title: 'Disponível somente no Android' });
      return;
    }

    setPermissionAction('accessibility');
    try {
      await NativeGps.openAccessibilitySettings();
    } catch (error) {
      console.error('Erro abrindo configurações de acessibilidade:', error);
      toast({ variant: 'destructive', title: 'Não foi possível abrir as configurações de acessibilidade' });
    } finally {
      setPermissionAction(null);
    }
  };

  // Ativação / Desativação do Overlay
  const handleToggleOverlay = async (val: boolean) => {
    setOverlayEnabled(val);
    if (typeof window !== 'undefined') {
      localStorage.setItem('nocorre_overlay_enabled', String(val));
    }

    try {
      await NativeGps.setUberOverlayEnabled({ enabled: val });
      if (val && isAndroid) {
        const permission = await NativeGps.canDrawOverlays();
        setOverlayPermissionGranted(permission.granted);
        if (!permission.granted) {
          await NativeGps.requestOverlayPermission();
          return;
        }
      }
    } catch (error) {
      console.error('Erro atualizando overlay:', error);
      toast({ variant: 'destructive', title: 'Não foi possível atualizar o overlay' });
      return;
    }

    toast({
      title: val ? 'Overlay ativado' : 'Overlay desativado',
      description: val 
        ? 'O recurso está habilitado. Confira as permissões do Android abaixo para exibi-lo nas corridas.'
        : 'O overlay foi desativado e não será exibido sobre a Uber.',
    });
  };

  const handleDeleteAccountRequest = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!deleteAccountPassword || deletingAccount) return;

    setDeletingAccount(true);
    try {
      await api.delete('/auth/account', {
        data: { password: deleteAccountPassword },
      });

      await Promise.allSettled([
        NativeGps.stopGps(),
        NativeGps.resetDistance(),
        NativeGps.clearShiftState(),
        NativeGps.clearGpsLog(),
        NativeGps.clearAccountLocalData(),
        NativeGps.hideOverlay(),
        NativeGps.hideUberOverlay(),
      ]);

      localStorage.clear();
      sessionStorage.clear();
      setDeleteAccountPassword('');
      setIsDeleteAccountDialogOpen(false);
      logout();
      window.location.replace('/login');
    } catch (error: any) {
      const responseMessage = error?.response?.data?.message;
      const isIncorrectPassword =
        error?.response?.status === 401 && responseMessage === 'Invalid password';

      setDeleteAccountPassword('');
      toast({
        variant: 'destructive',
        title: isIncorrectPassword ? 'Senha incorreta' : 'Não foi possível excluir a conta',
        description: isIncorrectPassword
          ? 'Confira sua senha atual e tente novamente.'
          : responseMessage || 'Tente novamente em instantes.',
      });
    } finally {
      setDeletingAccount(false);
    }
  };

  const overlayReady = Boolean(
    isAndroid && overlayEnabled && overlayPermissionGranted && accessibilityServiceEnabled
  );
  const overlayStatusText = !overlayEnabled
    ? 'Desativado no NoCorre'
    : !isAndroid
      ? 'Disponível somente no Android'
      : refreshingOverlayPermissions
        ? 'Consultando permissões...'
        : overlayReady
          ? 'Pronto para exibir nas corridas'
          : 'Permissões pendentes';

  const permissionLabel = (granted: boolean | null) => {
    if (!isAndroid) return 'Android';
    if (refreshingOverlayPermissions || granted === null) return 'Verificando';
    return granted ? 'Concedida' : 'Necessária';
  };

  if (loading) {
    return (
      <div className="min-h-[80vh] flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-10 h-10 text-primary animate-spin" />
        <p className="text-sm text-muted-foreground animate-pulse font-medium">Carregando configurações...</p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md md:max-w-3xl lg:max-w-5xl xl:max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6 animate-in fade-in duration-300 pb-28">
      {/* CARD DO PERFIL DO MOTORISTA */}
      <Card className="relative overflow-hidden rounded-3xl border border-border/80 bg-card/80 p-5 shadow-sm">
        <div className="absolute top-0 right-0 w-32 h-32 bg-primary/10 rounded-full blur-2xl pointer-events-none" />
        <div className="flex items-center justify-between relative z-10">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-primary to-emerald-400 p-[2px] shadow-sm">
              <div className="w-full h-full rounded-2xl bg-card flex items-center justify-center text-primary font-headline font-black text-xl">
                {(user?.name?.[0] || 'M').toUpperCase()}
              </div>
            </div>
            <div className="space-y-0.5">
              <h2 className="text-base font-headline font-black text-foreground">{user?.name || 'Motorista'}</h2>
              <p className="text-xs text-muted-foreground truncate max-w-[180px]">{user?.email}</p>
            </div>
          </div>
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={logout} 
            className="h-10 w-10 rounded-xl text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
            title="Sair da Conta"
          >
            <LogOut className="w-4 h-4" />
          </Button>
        </div>
      </Card>

      {/* SELETOR MODULAR DE SEÇÕES */}
      <div className="grid grid-cols-3 p-1 rounded-2xl bg-secondary/50 border border-border/70 backdrop-blur-sm gap-1">
        <button
          type="button"
          onClick={() => setActiveSection('costs')}
          className={cn(
            "flex flex-col items-center justify-center py-2.5 px-2 rounded-xl text-xs font-bold transition-all gap-1",
            activeSection === 'costs'
              ? "bg-card text-foreground shadow-sm border border-border/60"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <div className="flex items-center gap-1.5">
            {vehicleType === 'MOTORCYCLE' ? <Bike className="w-4 h-4 text-emerald-400" /> : <Car className="w-4 h-4 text-emerald-400" />}
            <span>Custos</span>
          </div>
          <span className="text-[0.5625rem] font-normal text-muted-foreground">Veículo & Peças</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('overlay')}
          className={cn(
            "flex flex-col items-center justify-center py-2.5 px-2 rounded-xl text-xs font-bold transition-all gap-1",
            activeSection === 'overlay'
              ? "bg-card text-foreground shadow-sm border border-border/60"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <div className="flex items-center gap-1.5">
            <Layers className="w-4 h-4 text-primary" />
            <span>Overlay</span>
          </div>
          <span className="text-[0.5625rem] font-normal text-muted-foreground">Uber & Corridas</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSection('account')}
          className={cn(
            "flex flex-col items-center justify-center py-2.5 px-2 rounded-xl text-xs font-bold transition-all gap-1",
            activeSection === 'account'
              ? "bg-card text-foreground shadow-sm border border-border/60"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <div className="flex items-center gap-1.5">
            <Sliders className="w-4 h-4 text-amber-400" />
            <span>Preferências</span>
          </div>
          <span className="text-[0.5625rem] font-normal text-muted-foreground">Tema & App</span>
        </button>
      </div>

      {/* ============================================================== */}
      {/* SEÇÃO 1: VEÍCULO, CONSUMO DE COMBUSTÍVEL & MANUTENÇÃO           */}
      {/* ============================================================== */}
      {activeSection === 'costs' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in duration-200">
          {/* ESCOLHA DO TIPO DE VEÍCULO (MOTO / CARRO) */}
          <div className="space-y-3 lg:col-span-1">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-primary/10 text-primary border border-primary/20">
                  {vehicleType === 'MOTORCYCLE' ? <Bike className="w-4 h-4" /> : <Car className="w-4 h-4" />}
                </div>
                <div>
                  <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
                    Tipo de Veículo
                  </h3>
                </div>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setPendingVehicleType(vehicleType);
                  setIsResetConfirmOpen(true);
                }}
                disabled={resettingTemplate}
                className="h-8 px-2.5 text-[0.6875rem] font-bold text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/10 gap-1.5 rounded-lg"
              >
                {resettingTemplate ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                Resetar Template
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={updatingVehicleType}
                onClick={() => handleUpdateVehicleType('MOTORCYCLE')}
                className={cn(
                  "flex flex-col items-center justify-center p-3.5 rounded-2xl border transition-all text-center gap-1.5 relative",
                  vehicleType === 'MOTORCYCLE'
                    ? "border-emerald-500 bg-emerald-500/15 text-emerald-400 shadow-md shadow-emerald-500/10 ring-1 ring-emerald-500"
                    : "border-border/70 bg-card/60 text-muted-foreground hover:bg-secondary/40 hover:text-foreground",
                  updatingVehicleType && "opacity-70 cursor-not-allowed"
                )}
              >
                <div className="flex items-center gap-2">
                  <Bike className="w-5 h-5" />
                  <span className="font-headline font-black text-sm">Moto</span>
                  {updatingVehicleType && vehicleType === 'MOTORCYCLE' && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                  )}
                </div>
                <span className="text-[0.625rem] text-muted-foreground font-medium">35 km/l padrão</span>
              </button>

              <button
                type="button"
                disabled={updatingVehicleType}
                onClick={() => handleUpdateVehicleType('CAR')}
                className={cn(
                  "flex flex-col items-center justify-center p-3.5 rounded-2xl border transition-all text-center gap-1.5 relative",
                  vehicleType === 'CAR'
                    ? "border-emerald-500 bg-emerald-500/15 text-emerald-400 shadow-md shadow-emerald-500/10 ring-1 ring-emerald-500"
                    : "border-border/70 bg-card/60 text-muted-foreground hover:bg-secondary/40 hover:text-foreground",
                  updatingVehicleType && "opacity-70 cursor-not-allowed"
                )}
              >
                <div className="flex items-center gap-2">
                  <Car className="w-5 h-5" />
                  <span className="font-headline font-black text-sm">Carro</span>
                  {updatingVehicleType && vehicleType === 'CAR' && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                  )}
                </div>
                <span className="text-[0.625rem] text-muted-foreground font-medium">11 km/l padrão</span>
              </button>
            </div>
          </div>

          {/* COMBUSTÍVEL & CONSUMO */}
          <div className="space-y-3 lg:col-span-1">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-primary/10 text-primary border border-primary/20">
                  <Fuel className="w-3.5 h-3.5" />
                </div>
                <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
                  Combustível & Consumo
                </h3>
              </div>
              <span className="text-[0.6875rem] font-bold text-emerald-400 tabular-nums">
                R$ {fuelCostPerKm.toFixed(3)}/km
              </span>
            </div>

            <Card className="rounded-2xl border border-border/70 bg-card/70 shadow-sm">
              <CardContent className="p-4 grid grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <Label className="text-[0.625rem] uppercase font-bold text-muted-foreground tracking-wider flex items-center gap-1">
                    <Fuel className="w-3 h-3 text-primary" /> Preço Litro (R$)
                  </Label>
                  <CurrencyInput 
                    value={fuel.fuelPrice} 
                    onChange={(val) => setFuel(f => ({ ...f, fuelPrice: val }))}
                    className="bg-secondary/40 border-border/80 h-11 rounded-xl text-base font-bold tabular-nums" 
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[0.625rem] uppercase font-bold text-muted-foreground tracking-wider flex items-center gap-1">
                    <Gauge className="w-3 h-3 text-primary" /> Consumo (KM/L)
                  </Label>
                  <Input 
                    type="number" 
                    step="0.1" 
                    value={fuel.kmPerLiter} 
                    onChange={(e) => setFuel(f => ({ ...f, kmPerLiter: Number(e.target.value) }))}
                    className="bg-secondary/40 border-border/80 h-11 rounded-xl text-base font-bold tabular-nums" 
                  />
                </div>
              </CardContent>
            </Card>
          </div>

          {/* ITENS DE MANUTENÇÃO & PEÇAS */}
          <div className="space-y-3 lg:col-span-2">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-500 border border-amber-500/20">
                  <Wrench className="w-3.5 h-3.5" />
                </div>
                <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">
                  Itens de Manutenção ({items.length})
                </h3>
              </div>

              <Button
                type="button"
                size="sm"
                onClick={() => setIsAddModalOpen(true)}
                className="h-8 px-3 text-xs font-bold bg-primary/10 hover:bg-primary/20 text-primary border border-primary/20 rounded-xl gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar Item
              </Button>
            </div>

            {items.length === 0 ? (
              <Card className="rounded-2xl border border-dashed border-border/80 bg-card/40 p-6 text-center space-y-3">
                <Wrench className="w-8 h-8 text-muted-foreground/60 mx-auto" />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-foreground">Nenhum item cadastrado</p>
                  <p className="text-xs text-muted-foreground">
                    Adicione peças personalizadas ou restaure o template padrão do veículo.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleConfirmResetTemplate(vehicleType)}
                  className="rounded-xl text-xs font-bold gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-primary" />
                  Carregar Template de {vehicleType === 'MOTORCYCLE' ? 'Moto' : 'Carro'}
                </Button>
              </Card>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
                {items.map((item, index) => {
                  const itemCostKm = item.lifespanKm > 0 ? (item.price / item.lifespanKm) : 0;

                  return (
                    <Card 
                      key={item._id || item.key || `item-${index}`} 
                      className="rounded-2xl border border-border/80 bg-card/75 shadow-sm transition-all duration-200 overflow-hidden"
                    >
                      <CardHeader className="p-3.5 pb-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Input
                              value={item.name}
                              onChange={(e) => handleItemFieldChange(index, 'name', e.target.value)}
                              className="h-8 text-xs font-bold bg-transparent border-transparent hover:border-border/60 focus:bg-background px-1.5 rounded-lg truncate"
                              placeholder="Nome do item..."
                            />
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right">
                              <span className="text-xs font-bold tabular-nums block text-emerald-400">
                                R$ {itemCostKm.toFixed(3)}/km
                              </span>
                            </div>

                            {!item.isDefault && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={deletingItemId === (item._id || item.id)}
                                onClick={() => handleDeleteItem(index)}
                                className="h-7 w-7 text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 rounded-lg"
                                title="Excluir item"
                              >
                                {deletingItemId === (item._id || item.id) ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-destructive" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </Button>
                            )}
                          </div>
                        </div>
                      </CardHeader>

                      <CardContent className="p-3.5 pt-0 grid grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <Label className="text-[0.5625rem] uppercase font-semibold text-muted-foreground tracking-wider">
                            Valor (R$)
                          </Label>
                          <CurrencyInput
                            value={item.price}
                            onChange={(val) => handleItemFieldChange(index, 'price', val)}
                            className="h-9 text-xs font-bold bg-secondary/40 rounded-xl tabular-nums"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-[0.5625rem] uppercase font-semibold text-muted-foreground tracking-wider">
                            Durabilidade (KM)
                          </Label>
                          <Input
                            type="number"
                            step="500"
                            value={item.lifespanKm}
                            onChange={(e) => handleItemFieldChange(index, 'lifespanKm', Number(e.target.value))}
                            className="h-9 text-xs font-bold bg-secondary/40 rounded-xl tabular-nums"
                          />
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>

          {/* SNAPSHOT & RESUMO DO CUSTO TOTAL OPERACIONAL POR KM */}
          <Card className="rounded-3xl border border-primary/40 bg-gradient-to-br from-primary/10 via-card/90 to-card p-5 shadow-lg relative overflow-hidden lg:col-span-1">
            <div className="absolute top-0 right-0 w-28 h-28 bg-emerald-500/10 rounded-full blur-xl pointer-events-none" />

            <div className="space-y-3 relative z-10">
              <div className="flex items-center justify-between">
                <span className="text-[0.625rem] uppercase font-bold tracking-widest text-emerald-400">
                  Custo Operacional Total
                </span>
                <span className="text-[0.625rem] font-semibold text-muted-foreground px-2 py-0.5 rounded-full bg-secondary/60">
                  {vehicleType === 'MOTORCYCLE' ? 'MOTO' : 'CARRO'}
                </span>
              </div>

              <div className="flex items-baseline justify-between border-b border-border/60 pb-3">
                <div>
                  <p className="text-2xl font-headline font-black text-foreground tabular-nums tracking-tight">
                    R$ {totalCalculatedCostPerKm.toFixed(2)}
                    <span className="text-xs font-semibold text-muted-foreground ml-1">/km rodado</span>
                  </p>
                  <p className="text-[0.6875rem] text-muted-foreground mt-0.5">
                    Utilizado no cálculo do Lucro Líquido no overlay da Uber
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-2.5 rounded-xl bg-secondary/40 border border-border/50">
                  <span className="text-[0.625rem] font-semibold text-muted-foreground uppercase block">Combustível</span>
                  <span className="text-xs font-bold text-foreground tabular-nums">
                    R$ {fuelCostPerKm.toFixed(3)}/km
                  </span>
                </div>

                <div className="p-2.5 rounded-xl bg-secondary/40 border border-border/50">
                  <span className="text-[0.625rem] font-semibold text-muted-foreground uppercase block">Manutenção</span>
                  <span className="text-xs font-bold text-foreground tabular-nums">
                    R$ {itemsCostPerKm.toFixed(3)}/km
                  </span>
                </div>
              </div>
            </div>
          </Card>

          {/* BOTÃO SALVAR CUSTOS & MANUTENÇÃO (PUT /maintenance-settings/update) */}
          <Button 
            type="button" 
            onClick={handleSaveCosts}
            disabled={saving} 
            className="w-full h-14 rounded-2xl font-headline font-black text-sm tracking-wide gap-2 bg-primary hover:bg-primary/90 text-primary-foreground shadow-lg shadow-primary/25 active:scale-[0.99] transition-all lg:col-span-2"
          >
            {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <CircleDollarSign className="w-5 h-5" />}
            SALVAR CUSTOS & MANUTENÇÃO
          </Button>
        </div>
      )}

      {/* ============================================================== */}
      {/* SEÇÃO 2: OVERLAY & CONFIGURAÇÃO DE CORRIDAS (STEAM/UBER)       */}
      {/* ============================================================== */}
      {activeSection === 'overlay' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-in fade-in duration-200">
          {/* ATIVAÇÃO DO OVERLAY FLUTUANTE */}
          <Card className="rounded-3xl border border-border/80 bg-card/85 p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-primary/10 text-primary border border-primary/20">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground font-headline">Overlay Flutuante</h3>
                  <p className="text-xs text-muted-foreground">Exibição sobreposta nas chamadas Uber</p>
                </div>
              </div>
              <Switch 
                checked={overlayEnabled}
                onCheckedChange={handleToggleOverlay}
                aria-label="Ativar Overlay da Uber"
              />
            </div>

            <div className="p-3 rounded-2xl bg-secondary/30 border border-border/50 text-xs text-muted-foreground space-y-1">
              <div className="flex items-center gap-2 text-foreground font-medium">
                <span className={cn(
                  "w-2 h-2 rounded-full",
                  overlayReady ? "bg-emerald-400" : overlayEnabled ? "bg-amber-400" : "bg-muted-foreground"
                )} />
                Status: {overlayStatusText}
              </div>
              <p className="text-[0.6875rem] leading-relaxed">
                O NoCorre só exibe os dados da corrida quando o recurso está habilitado e as permissões abaixo estão concedidas. Custo atual: R$ {totalCalculatedCostPerKm.toFixed(2)}/km.
              </p>
            </div>
          </Card>

          {/* PERMISSÕES DO ANDROID */}
          <Card className="rounded-3xl border border-border/80 bg-card/85 p-5 shadow-sm space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Permissões do Sistema</span>
            </div>

            <div className="space-y-2 text-xs">
              <button
                type="button"
                onClick={openOverlayPermissionSettings}
                disabled={permissionAction !== null || refreshingOverlayPermissions}
                className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-secondary/30 border border-border/40 text-left disabled:opacity-60"
              >
                <div>
                  <p className="font-bold text-foreground">Sobreposição de Tela</p>
                  <p className="text-[0.625rem] text-muted-foreground">Toque para abrir a permissão do Android</p>
                </div>
                <span className={cn(
                  "shrink-0 text-[0.625rem] font-bold px-2 py-0.5 rounded-full border",
                  overlayPermissionGranted
                    ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
                    : "text-amber-400 bg-amber-500/10 border-amber-500/20"
                )}>
                  {permissionAction === 'overlay' ? 'Abrindo...' : permissionLabel(overlayPermissionGranted)}
                </span>
              </button>

              <button
                type="button"
                onClick={openAccessibilitySettings}
                disabled={permissionAction !== null || refreshingOverlayPermissions}
                className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-secondary/30 border border-border/40 text-left disabled:opacity-60"
              >
                <div>
                  <p className="font-bold text-foreground">Serviço de Acessibilidade</p>
                  <p className="text-[0.625rem] text-muted-foreground">Toque para conferir ou ativar em Acessibilidade</p>
                </div>
                <span className={cn(
                  "shrink-0 text-[0.625rem] font-bold px-2 py-0.5 rounded-full border",
                  accessibilityServiceEnabled
                    ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
                    : "text-amber-400 bg-amber-500/10 border-amber-500/20"
                )}>
                  {permissionAction === 'accessibility' ? 'Abrindo...' : permissionLabel(accessibilityServiceEnabled)}
                </span>
              </button>
            </div>
          </Card>

          {/* CRITÉRIOS DO SEMÁFORO DE OFERTAS */}
          <Card className="rounded-3xl border border-primary/20 bg-card/80 p-5 shadow-sm space-y-4 relative overflow-hidden lg:col-span-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
                  <Star className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-widest font-headline">
                    Critérios e rating de corridas
                  </h3>
                  <p className="text-[0.6875rem] text-muted-foreground">Filtro inteligente de chamadas</p>
                </div>
              </div>
              <span className="text-[0.5625rem] uppercase font-black px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                  Semáforo ativo
              </span>
            </div>

            <div className="space-y-3 opacity-90">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground font-medium flex items-center gap-1">
                    <Star className="w-3.5 h-3.5 text-amber-400" /> Nota mínima do passageiro
                  </span>
                  <span className="font-bold text-foreground tabular-nums">{minRating.toFixed(2)} ★</span>
                </div>
                <Input 
                  type="number" 
                  step="0.05" 
                  min="4.0" 
                  max="5.0"
                  value={minRating}
                  disabled
                  className="h-10 rounded-xl bg-secondary/40 border-border/80 text-xs font-bold"
                />
                <p className="text-[0.625rem] text-muted-foreground">Indisponível: a oferta capturada não fornece a nota do passageiro.</p>
              </div>

              <div className="space-y-5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground font-medium flex items-center gap-1">
                      <CircleDollarSign className="w-3.5 h-3.5 text-emerald-400" /> Ganho por quilômetro
                    </span>
                    <span className="font-bold text-foreground tabular-nums">R$ {pricePerKmThresholds[0].toFixed(2)} – R$ {pricePerKmThresholds[1].toFixed(2)}</span>
                  </div>
                  <DualThresholdSlider
                    min={0}
                    max={10}
                    step={0.1}
                    values={pricePerKmThresholds}
                    onValueChange={setPricePerKmThresholds}
                    formatValue={(value) => `R$ ${value.toFixed(2)}/km`}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground font-medium flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-primary" /> Ganho por hora
                    </span>
                    <span className="font-bold text-foreground tabular-nums">R$ {hourlyRateThresholds[0].toFixed(0)} – R$ {hourlyRateThresholds[1].toFixed(0)}</span>
                  </div>
                  <DualThresholdSlider
                    min={0}
                    max={200}
                    step={1}
                    values={hourlyRateThresholds}
                    onValueChange={setHourlyRateThresholds}
                    formatValue={(value) => `R$ ${value.toFixed(0)}/h`}
                  />
                </div>
              </div>
            </div>

            <p className="text-[0.625rem] text-muted-foreground/80 leading-relaxed italic border-t border-border/40 pt-2.5">
              💡 Abaixo do marcador vermelho a oferta fica vermelha; entre os marcadores fica amarela; acima do marcador verde fica verde. A nota do passageiro ainda não é capturada pela oferta.
            </p>
          </Card>
        </div>
      )}

      {/* ============================================================== */}
      {/* SEÇÃO 3: PREFERÊNCIAS DO APP, TEMA & CONTA                      */}
      {/* ============================================================== */}
      {activeSection === 'account' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-in fade-in duration-200">
          {/* TEMA VISUAL */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest px-1">Tema da Interface</h3>
            <Card className="rounded-2xl border border-border/70 bg-card/70 p-1.5 shadow-sm">
              <CardContent className="p-0 flex items-center justify-around gap-1">
                {[
                  { id: 'light', icon: Sun, label: 'Claro' },
                  { id: 'dark', icon: Moon, label: 'Escuro' },
                  { id: 'system', icon: Monitor, label: 'Sistema' },
                ].map((t) => (
                  <Button 
                    key={t.id}
                    variant={theme === t.id ? 'secondary' : 'ghost'} 
                    size="sm" 
                    className={cn(
                      "flex-1 gap-2 rounded-xl text-xs font-bold uppercase transition-all h-10",
                      theme === t.id ? "bg-primary/10 text-primary border border-primary/20" : "text-muted-foreground hover:text-foreground"
                    )}
                    onClick={() => setTheme(t.id)}
                  >
                    <t.icon className="w-3.5 h-3.5" /> {t.label}
                  </Button>
                ))}
              </CardContent>
            </Card>
          </div>

          {/* DADOS DA CONTA */}
          <Card className="rounded-2xl border border-border/80 bg-card/80 p-4 space-y-3">
            <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Informações da Conta</h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1.5 border-b border-border/40">
                <span className="text-muted-foreground">Nome</span>
                <span className="font-bold text-foreground">{user?.name}</span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-border/40">
                <span className="text-muted-foreground">E-mail</span>
                <span className="font-bold text-foreground">{user?.email}</span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-muted-foreground">Tipo de Veículo Atual</span>
                <span className="font-bold text-emerald-400">
                  {vehicleType === 'MOTORCYCLE' ? 'Motocicleta' : 'Automóvel (Carro)'}
                </span>
              </div>
            </div>
          </Card>

          {/* EXCLUSÃO DE CONTA */}
          <Card className="rounded-2xl border border-destructive/30 bg-card/80 p-4 space-y-3">
            <div>
              <h3 className="text-xs font-bold text-destructive uppercase tracking-widest">Excluir conta</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                A exclusão remove permanentemente sua conta e os dados associados.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsDeleteAccountDialogOpen(true)}
              className="w-full h-11 rounded-xl border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive font-bold text-xs gap-2"
            >
              <Trash2 className="w-4 h-4" />
              SOLICITAR EXCLUSÃO DA CONTA
            </Button>
          </Card>

          {/* BOTÃO LOGOUT */}
          <Button
            type="button"
            variant="destructive"
            onClick={logout}
            className="w-full h-12 rounded-2xl font-bold text-xs gap-2 lg:col-span-2"
          >
            <LogOut className="w-4 h-4" />
            DESCONECTAR DESTA CONTA
          </Button>
        </div>
      )}

      {/* MODAL / DIALOG: ADICIONAR ITEM CUSTOMIZADO */}
      <Dialog open={isAddModalOpen} onOpenChange={setIsAddModalOpen}>
        <DialogContent className="sm:max-w-md rounded-3xl border border-border/80 bg-card/95 backdrop-blur-xl">
          <DialogHeader>
            <DialogTitle className="font-headline font-bold text-lg flex items-center gap-2">
              <Plus className="w-5 h-5 text-primary" />
              Novo Item de Manutenção
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Adicione uma peça, componente ou serviço recorrente do seu {vehicleType === 'MOTORCYCLE' ? 'moto' : 'carro'}.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddNewItem} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="itemName" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Nome do Item
              </Label>
              <Input
                id="itemName"
                placeholder="Ex: Pastilhas de freio, Correia, Amortecedor..."
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                className="h-11 rounded-xl bg-secondary/40 border-border/80 font-medium"
                autoFocus
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Preço Estimado
                </Label>
                <CurrencyInput
                  value={newItemPrice}
                  onChange={(val) => setNewItemPrice(val)}
                  className="h-11 rounded-xl bg-secondary/40 border-border/80 font-bold tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="itemKm" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Durabilidade (KM)
                </Label>
                <Input
                  id="itemKm"
                  type="number"
                  step="500"
                  value={newItemKm}
                  onChange={(e) => setNewItemKm(Number(e.target.value))}
                  className="h-11 rounded-xl bg-secondary/40 border-border/80 font-bold tabular-nums"
                />
              </div>
            </div>

            {newItemKm > 0 && newItemPrice > 0 && (
              <div className="p-3 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-between text-xs">
                <span className="text-muted-foreground font-medium">Impacto no Custo:</span>
                <span className="font-bold text-emerald-400 tabular-nums">
                  + R$ {(newItemPrice / newItemKm).toFixed(3)}/km
                </span>
              </div>
            )}

            <DialogFooter className="pt-2 gap-2 sm:gap-0">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setIsAddModalOpen(false)}
                className="rounded-xl"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={addingItem}
                className="rounded-xl font-bold bg-primary hover:bg-primary/90 text-primary-foreground gap-1.5"
              >
                {addingItem ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                ADICIONAR ITEM
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL / DIALOG: CONFIRMAÇÃO DE RESET DE TEMPLATE */}
      <Dialog open={isResetConfirmOpen} onOpenChange={setIsResetConfirmOpen}>
        <DialogContent className="sm:max-w-md rounded-3xl border border-border/80 bg-card/95 backdrop-blur-xl">
          <DialogHeader>
            <DialogTitle className="font-headline font-bold text-lg flex items-center gap-2 text-amber-400">
              <AlertTriangle className="w-5 h-5" />
              Aplicar Template de {pendingVehicleType === 'MOTORCYCLE' ? 'Moto' : 'Carro'}?
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground pt-1.5">
              Esta ação substituirá a lista de itens atual pelas sugestões oficiais pré-configuradas de{' '}
              <strong className="text-foreground">{pendingVehicleType === 'MOTORCYCLE' ? 'Moto (30 km/l, relação, pneus, óleo)' : 'Carro (11 km/l, óleo e filtros, 4 pneus, pastilhas, alinhamento)'}</strong>.
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="pt-2 gap-2 sm:gap-0">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIsResetConfirmOpen(false)}
              className="rounded-xl"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => pendingVehicleType && handleConfirmResetTemplate(pendingVehicleType)}
              className="rounded-xl font-bold bg-emerald-500 hover:bg-emerald-600 text-black gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              SIM, APLICAR TEMPLATE
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* CONFIRMAÇÃO DE EXCLUSÃO DE CONTA */}
      <Dialog
        open={isDeleteAccountDialogOpen}
        onOpenChange={(open) => {
          if (deletingAccount) return;
          setIsDeleteAccountDialogOpen(open);
          if (!open) setDeleteAccountPassword('');
        }}
      >
        <DialogContent className="sm:max-w-md rounded-3xl border border-destructive/30 bg-card/95 backdrop-blur-xl">
          <DialogHeader>
            <DialogTitle className="font-headline font-bold text-lg flex items-center gap-2 text-destructive">
              <AlertTriangle className="w-5 h-5" />
              Confirmar exclusão da conta
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground pt-1.5">
              Esta ação é permanente. Digite sua senha atual para excluir sua conta NoCorre.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleDeleteAccountRequest} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="delete-account-password" className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Senha da conta
              </Label>
              <Input
                id="delete-account-password"
                type="password"
                autoComplete="current-password"
                value={deleteAccountPassword}
                onChange={(event) => setDeleteAccountPassword(event.target.value)}
                placeholder="Digite sua senha"
                className="h-11 rounded-xl bg-secondary/40 border-border/80"
                disabled={deletingAccount}
                required
              />
            </div>

            <DialogFooter className="pt-1 gap-2 sm:gap-0">
              <Button type="button" variant="ghost" onClick={() => setIsDeleteAccountDialogOpen(false)} disabled={deletingAccount} className="rounded-xl">
                Cancelar
              </Button>
              <Button type="submit" variant="destructive" disabled={!deleteAccountPassword || deletingAccount} className="rounded-xl gap-2">
                {deletingAccount ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                {deletingAccount ? 'Excluindo conta...' : 'Excluir conta'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
