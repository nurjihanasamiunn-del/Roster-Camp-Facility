struct Parser<'a> {
    input: &'a [u8],
    offset: usize,
}

fn checked(value: f64) -> Result<f64, String> {
    if value.is_finite() {
        Ok(value)
    } else {
        Err("Hasil di luar batas kalkulator.".into())
    }
}

pub fn evaluate(expression: &str) -> Result<String, String> {
    let expression = expression
        .replace('×', "*")
        .replace('÷', "/")
        .replace('−', "-")
        .replace(',', ".");
    if expression.trim().is_empty() {
        return Err("Masukkan perhitungan terlebih dahulu.".into());
    }
    if expression.len() > 256 {
        return Err("Perhitungan terlalu panjang.".into());
    }
    let mut parser = Parser {
        input: expression.as_bytes(),
        offset: 0,
    };
    let result = parser.sum()?;
    if parser.peek().is_some() {
        return Err("Periksa tanda operasi dan tanda kurung.".into());
    }
    if result == 0.0 {
        return Ok("0".into());
    }
    // Round to 12 significant digits for a readable display and reuse results as input.
    let rounded = format!("{result:.11e}").parse::<f64>().unwrap_or(result);
    let rounded = if rounded.is_finite() { rounded } else { result };
    Ok(if rounded.abs() >= 1e12 || rounded.abs() < 1e-8 {
        format!("{rounded:e}")
    } else {
        rounded.to_string()
    })
}

impl Parser<'_> {
    fn peek(&mut self) -> Option<u8> {
        while self
            .input
            .get(self.offset)
            .is_some_and(u8::is_ascii_whitespace)
        {
            self.offset += 1;
        }
        self.input.get(self.offset).copied()
    }

    fn take(&mut self, token: u8) -> bool {
        if self.peek() == Some(token) {
            self.offset += 1;
            true
        } else {
            false
        }
    }

    fn sum(&mut self) -> Result<f64, String> {
        let mut value = self.product()?;
        while let Some(operation @ (b'+' | b'-')) = self.peek() {
            self.offset += 1;
            let right = self.product()?;
            value = checked(if operation == b'+' {
                value + right
            } else {
                value - right
            })?;
        }
        Ok(value)
    }

    fn product(&mut self) -> Result<f64, String> {
        let mut value = self.factor()?;
        while let Some(operation @ (b'*' | b'/')) = self.peek() {
            self.offset += 1;
            let right = self.factor()?;
            if operation == b'/' && right == 0.0 {
                return Err("Pembagian dengan nol tidak bisa dihitung.".into());
            }
            value = checked(if operation == b'*' {
                value * right
            } else {
                value / right
            })?;
        }
        Ok(value)
    }

    fn factor(&mut self) -> Result<f64, String> {
        if self.take(b'-') {
            return Ok(-self.factor()?);
        }
        if self.take(b'+') {
            return self.factor();
        }
        let value = if self.take(b'(') {
            let value = self.sum()?;
            if !self.take(b')') {
                return Err("Tanda kurung penutup belum ada.".into());
            }
            value
        } else {
            self.number()?
        };
        Ok(if self.take(b'%') {
            value / 100.0
        } else {
            value
        })
    }

    fn digits(&mut self) {
        while self.input.get(self.offset).is_some_and(u8::is_ascii_digit) {
            self.offset += 1;
        }
    }

    fn number(&mut self) -> Result<f64, String> {
        self.peek();
        let start = self.offset;
        self.digits();
        if self.input.get(self.offset) == Some(&b'.') {
            self.offset += 1;
            self.digits();
        }
        if matches!(self.input.get(self.offset), Some(b'e' | b'E')) {
            self.offset += 1;
            if matches!(self.input.get(self.offset), Some(b'+' | b'-')) {
                self.offset += 1;
            }
            self.digits();
        }
        let value = std::str::from_utf8(&self.input[start..self.offset])
            .ok()
            .and_then(|text| text.parse::<f64>().ok())
            .ok_or("Masukkan angka atau operasi yang valid.")?;
        checked(value)
    }
}
