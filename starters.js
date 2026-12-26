// Example scripts for a new library. They are ordinary scripts: edit or delete them.
const STARTERS = [
{name: 'Two moving averages', code: `//@version=6
indicator("Two moving averages", "2 MA", overlay = true)
fastLen = input.int(20, "Fast length", minval = 1)
slowLen = input.int(50, "Slow length", minval = 1)
maType  = input.string("EMA", "Type", options = ["EMA", "SMA"])

fast = maType == "EMA" ? ta.ema(close, fastLen) : ta.sma(close, fastLen)
slow = maType == "EMA" ? ta.ema(close, slowLen) : ta.sma(close, slowLen)
up   = fast > slow

p1 = plot(fast, "Fast", color = color.teal, linewidth = 2)
p2 = plot(slow, "Slow", color = color.gray, linewidth = 2)
fill(p1, p2, color = up ? color.new(color.teal, 85) : color.new(color.red, 85))
`},
{name: 'RSI with zones', code: `//@version=6
indicator("RSI with zones", "RSI")
len  = input.int(14, "Length", minval = 1)
src  = input.source(close, "Source")
high_ = input.int(70, "Upper level")
low_  = input.int(30, "Lower level")

r = ta.rsi(src, len)
plot(r, "RSI", color = r > high_ ? color.red : r < low_ ? color.teal : color.blue, linewidth = 2)
a = hline(high_, "Upper")
b = hline(low_, "Lower")
fill(a, b, color = color.new(color.blue, 92))
`},
{name: 'Crossover strategy', code: `//@version=6
strategy("Crossover strategy", "Crossover", overlay = true, initial_capital = 10000, default_qty_type = strategy.percent_of_equity, default_qty_value = 50, commission_type = strategy.commission.percent, commission_value = 0.1)
fastLen = input.int(20, "Fast length", minval = 1)
slowLen = input.int(50, "Slow length", minval = 1)

fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
goLong = ta.crossover(fast, slow)
goFlat = ta.crossunder(fast, slow)

if goLong
    strategy.entry("Long", strategy.long)
if goFlat
    strategy.close("Long")
`}];
